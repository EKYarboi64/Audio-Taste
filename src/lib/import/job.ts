import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { HttpError } from "@/lib/http/rateLimiter";
import {
  artistsDisplay,
  cleanArtistName,
  DiscogsClient,
  earliestVersion,
  VARIOUS_ARTISTS_ID,
  type CollectionRelease,
} from "@/lib/discogs/client";
import { MusicBrainzClient } from "@/lib/musicbrainz/client";
import { artistOrigin } from "@/lib/places/artistOrigin";
import { placeForDiscogsCountry } from "@/lib/places/discogsCountry";
import { PlaceIndex, type PlaceRow } from "@/lib/places/placeIndex";
import { resolvePlace, type PlaceSource } from "@/lib/places/resolvePlace";
import { SpotifyAuthError } from "@/lib/spotify/client";
import { matchInput, resolveSpotify } from "@/lib/spotify/match";
import { saveMatch, spotifyClient } from "@/lib/spotify/server";

export type ImportJob = {
  id: number;
  status: "running" | "done" | "failed";
  total: number;
  lookups_done: number;
  lookups_failed: number;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

export type StepResult = {
  job: ImportJob;
  phase: "masters" | "artists" | "fallback" | "placing" | "spotify" | "done";
  remaining: { masters: number; artists: number; fallback: number; spotify: number };
  placed?: { system: number; discogs: number; manual: number; unplaced: number };
};

const JOB_COLUMNS = "id, status, total, lookups_done, lookups_failed, error, started_at, finished_at";

// Module scope so request spacing carries over between steps served by a warm instance.
let discogs: DiscogsClient | undefined;
let musicbrainz: MusicBrainzClient | undefined;
function clients() {
  const env = serverEnv();
  discogs ??= new DiscogsClient({ token: env.DISCOGS_TOKEN, userAgent: env.DISCOGS_USER_AGENT });
  musicbrainz ??= new MusicBrainzClient({ userAgent: env.MUSICBRAINZ_USER_AGENT });
  return { discogs, musicbrainz, username: env.DISCOGS_USERNAME };
}

/** Rate limits and outages: stop this step and let the client retry, leaving the row pending. */
function isTransient(e: unknown) {
  return (e instanceof HttpError && (e.status === 429 || e.status >= 500)) || e instanceof TypeError;
}

async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

export async function latestJob(db: SupabaseClient, userId: string): Promise<ImportJob | null> {
  const rows = await must(
    db.from("import_jobs").select(JOB_COLUMNS).eq("user_id", userId).order("started_at", { ascending: false }).limit(1),
  );
  return (rows?.[0] as ImportJob | undefined) ?? null;
}

/**
 * Pulls the Discogs collection list and saves copies, releases and stub artists/masters.
 * Resumes a running job instead of starting a second one.
 */
export async function startImport(db: SupabaseClient, userId: string): Promise<ImportJob> {
  const running = await latestJob(db, userId);
  if (running?.status === "running") return running;

  const { discogs, username } = clients();
  const items = await discogs.collection(username);

  const artists = new Map<number, { discogs_artist_id: number; name: string }>();
  const masters = new Set<number>();
  const releases = new Map<number, Record<string, unknown>>();
  for (const it of items) {
    const b = it.basic_information;
    const primary = b.artists[0];
    if (primary) artists.set(primary.id, { discogs_artist_id: primary.id, name: cleanArtistName(primary.name) });
    if (b.master_id) masters.add(b.master_id);
    releases.set(b.id, releaseRow(it));
  }

  // Stubs never overwrite what earlier lookups found.
  if (artists.size)
    await must(db.from("artists").upsert([...artists.values()], { onConflict: "discogs_artist_id", ignoreDuplicates: true }));
  if (masters.size)
    await must(
      db.from("masters").upsert([...masters].map((master_id) => ({ master_id })), { onConflict: "master_id", ignoreDuplicates: true }),
    );
  if (releases.size)
    await must(db.from("releases").upsert([...releases.values()], { onConflict: "discogs_release_id" }));

  // Place columns are left out, so re-imports keep existing (including manual) placements.
  const copies = items.map((it) => ({
    user_id: userId,
    discogs_instance_id: it.instance_id,
    release_id: it.basic_information.id,
    folder_id: it.folder_id,
    date_added: it.date_added,
  }));
  if (copies.length)
    await must(db.from("collection_items").upsert(copies, { onConflict: "user_id,discogs_instance_id" }));

  // Copies removed from Discogs since the last import.
  const existing = await must(db.from("collection_items").select("id, discogs_instance_id").eq("user_id", userId));
  const current = new Set(items.map((i) => i.instance_id));
  const gone = (existing as { id: number; discogs_instance_id: number }[]).filter((r) => !current.has(r.discogs_instance_id));
  if (gone.length) await must(db.from("collection_items").delete().in("id", gone.map((g) => g.id)));

  const job = await must(
    db.from("import_jobs").insert({ user_id: userId, total: items.length }).select(JOB_COLUMNS).single(),
  );
  return job as ImportJob;
}

function releaseRow(it: CollectionRelease) {
  const b = it.basic_information;
  return {
    discogs_release_id: b.id,
    title: b.title,
    artists_display: artistsDisplay(b.artists),
    artists: b.artists.map((a) => ({ id: a.id, name: cleanArtistName(a.name), anv: a.anv || null, join: a.join || null })),
    primary_artist_id: b.artists[0]?.id ?? null,
    master_id: b.master_id || null,
    pressing_year: b.year || null,
    genres: b.genres ?? [],
    styles: b.styles ?? [],
    cover_url: b.cover_image || null,
    thumb_url: b.thumb || null,
  };
}

type ItemRow = {
  id: number;
  place_id: string | null;
  place_source: PlaceSource | null;
  release: {
    discogs_release_id: number;
    title: string;
    artists: { name: string; anv?: string | null }[] | null;
    master_id: number | null;
    pressing_year: number | null;
    pressing_country_raw: string | null;
    primary_artist_id: number | null;
    artist: { discogs_artist_id: number; lookup_status: "pending" | "found" | "not_found"; origin_place_id: string | null } | null;
    master: { master_id: number; main_release_id: number | null; original_country_raw: string | null; original_year: number | null } | null;
    /** The release_spotify row (one-to-one); null until the release has been matched. */
    spotify: { status: string } | { status: string }[] | null;
  };
};

const ITEM_SELECT =
  "id, place_id, place_source, release:releases!inner(discogs_release_id, title, artists, master_id, pressing_year, pressing_country_raw, " +
  "primary_artist_id, artist:artists(discogs_artist_id, lookup_status, origin_place_id), " +
  "master:masters(master_id, main_release_id, original_country_raw, original_year), spotify:release_spotify(status))";

/** PostgREST embeds a one-to-one relation as an object, but be safe if it ever comes back as a list. */
const spotifyMatched = (r: ItemRow["release"]) => (Array.isArray(r.spotify) ? r.spotify.length > 0 : r.spotify != null);

/** True when the record will need the Discogs first-release country to be placed. */
function needsFallback(it: ItemRow) {
  if (it.place_source === "manual") return false;
  const a = it.release.artist;
  const various = it.release.primary_artist_id === VARIOUS_ARTISTS_ID;
  return various || !a || (a.lookup_status !== "pending" && !a.origin_place_id);
}

function fallbackTodo(items: ItemRow[]) {
  const masters = new Map<number, ItemRow["release"]["master"]>();
  const releases = new Map<number, ItemRow["release"]>();
  for (const it of items) {
    if (!needsFallback(it)) continue;
    const r = it.release;
    if (r.master && r.master.original_country_raw == null) masters.set(r.master.master_id, r.master);
    else if (!r.master && r.pressing_country_raw == null) releases.set(r.discogs_release_id, r);
  }
  return { masters, releases };
}

/**
 * One time-boxed chunk of work. Phases run in order and each saves as it goes, so a step can
 * stop anywhere and the next one carries on:
 *   1. masters  – original year (and main release) for every album
 *   2. artists  – origin from MusicBrainz, once per artist ever
 *   3. fallback – Discogs first-release country, only for records the artist step couldn't place
 *   4. placing  – sets place_id / place_source on every non-manual copy
 *   5. spotify  – Spotify album for previews, once per release ever (skipped without credentials)
 */
export async function runStep(db: SupabaseClient, userId: string, jobId: number, budgetMs = 40_000): Promise<StepResult> {
  const deadline = Date.now() + budgetMs;
  const outOfTime = () => Date.now() > deadline;
  const { discogs, musicbrainz } = clients();

  const job = (await must(
    db.from("import_jobs").select(JOB_COLUMNS).eq("id", jobId).eq("user_id", userId).single(),
  )) as ImportJob;
  if (job.status !== "running") return { job, phase: "done", remaining: { masters: 0, artists: 0, fallback: 0, spotify: 0 } };

  const items = (await must(db.from("collection_items").select(ITEM_SELECT).eq("user_id", userId))) as unknown as ItemRow[];
  let done = 0;
  let failed = 0;
  let stoppedEarly = false;

  const pendingMasters = () =>
    new Map(items.filter((i) => i.release.master?.main_release_id == null && i.release.master).map((i) => [i.release.master!.master_id, i.release.master!]));
  const pendingArtists = () =>
    new Map(
      items
        .filter((i) => i.release.artist?.lookup_status === "pending")
        .map((i) => [i.release.artist!.discogs_artist_id, i.release.artist!]),
    );
  const spotify = spotifyClient();
  let spotifyOff = !spotify;
  const pendingSpotify = () =>
    spotifyOff
      ? new Map<number, ItemRow["release"]>()
      : new Map(items.filter((i) => !spotifyMatched(i.release)).map((i) => [i.release.discogs_release_id, i.release]));

  const finishStep = async (phase: StepResult["phase"], extra?: Partial<StepResult>): Promise<StepResult> => {
    const updated = (await must(
      db
        .from("import_jobs")
        .update({
          lookups_done: job.lookups_done + done,
          lookups_failed: job.lookups_failed + failed,
          updated_at: new Date().toISOString(),
          ...(phase === "done" ? { status: "done", finished_at: new Date().toISOString(), error: null } : {}),
        })
        .eq("id", jobId)
        .select(JOB_COLUMNS)
        .single(),
    )) as ImportJob;
    const fb = fallbackTodo(items);
    return {
      job: updated,
      phase,
      remaining: {
        masters: pendingMasters().size,
        artists: pendingArtists().size,
        fallback: fb.masters.size + fb.releases.size,
        spotify: pendingSpotify().size,
      },
      ...extra,
    };
  };

  /** Runs one lookup. Transient errors end the step (row stays pending); others mark it failed. */
  const attempt = async (fn: () => Promise<void>, onPermanentFailure: (e: unknown) => Promise<void>) => {
    try {
      await fn();
      done++;
    } catch (e) {
      if (isTransient(e)) {
        stoppedEarly = true;
        return false;
      }
      console.error("import lookup failed", e);
      await onPermanentFailure(e);
      failed++;
    }
    return true;
  };

  // 1. Masters
  for (const m of pendingMasters().values()) {
    if (outOfTime() || stoppedEarly) return finishStep("masters");
    await attempt(
      async () => {
        const data = await discogs.master(m.master_id);
        m.main_release_id = data?.main_release ?? 0;
        await must(
          db.from("masters").update({ main_release_id: m.main_release_id, original_year: data?.year || null }).eq("master_id", m.master_id),
        );
      },
      async () => {
        m.main_release_id = 0;
        await must(db.from("masters").update({ main_release_id: 0 }).eq("master_id", m.master_id));
      },
    );
  }
  if (stoppedEarly) return finishStep("masters");

  // 2. Artists
  const placeRows = (await must(
    db.from("places").select("id, level, name, parent_id, iso_code, mbid").in("level", ["continent", "country", "region", "city"]),
  )) as PlaceRow[];
  const places = new PlaceIndex(placeRows);

  for (const a of pendingArtists().values()) {
    if (outOfTime() || stoppedEarly) return finishStep("artists");
    await attempt(
      async () => {
        let mbid: string | null = null;
        let origin: Awaited<ReturnType<typeof artistOrigin>> = null;
        if (a.discogs_artist_id !== VARIOUS_ARTISTS_ID) {
          mbid = await musicbrainz.artistIdForDiscogs(a.discogs_artist_id);
          const artist = mbid ? await musicbrainz.artist(mbid) : null;
          origin = artist ? await artistOrigin(artist, places, (id) => musicbrainz.area(id)) : null;
        }
        if (origin?.newPlaces.length) {
          await must(db.from("places").upsert(origin.newPlaces, { onConflict: "id", ignoreDuplicates: true }));
        }
        a.lookup_status = origin ? "found" : "not_found";
        a.origin_place_id = origin?.placeId ?? null;
        await must(
          db
            .from("artists")
            .update({ mbid, origin_place_id: a.origin_place_id, lookup_status: a.lookup_status })
            .eq("discogs_artist_id", a.discogs_artist_id),
        );
      },
      async () => {
        a.lookup_status = "not_found";
        await must(db.from("artists").update({ lookup_status: "not_found" }).eq("discogs_artist_id", a.discogs_artist_id));
      },
    );
  }
  if (stoppedEarly) return finishStep("artists");

  // 3. Fallback countries, only where needed
  const fb = fallbackTodo(items);
  for (const m of fb.masters.values()) {
    if (!m || outOfTime() || stoppedEarly) return finishStep("fallback");
    await attempt(
      async () => {
        const first = earliestVersion(await discogs.masterVersions(m.master_id));
        m.original_country_raw = first?.country?.trim() || "Unknown";
        await must(db.from("masters").update({ original_country_raw: m.original_country_raw }).eq("master_id", m.master_id));
      },
      async () => {
        m.original_country_raw = "Unknown";
        await must(db.from("masters").update({ original_country_raw: "Unknown" }).eq("master_id", m.master_id));
      },
    );
  }
  for (const r of fb.releases.values()) {
    if (outOfTime() || stoppedEarly) return finishStep("fallback");
    await attempt(
      async () => {
        const data = await discogs.release(r.discogs_release_id);
        r.pressing_country_raw = data?.country?.trim() || "Unknown";
        await must(
          db.from("releases").update({ pressing_country_raw: r.pressing_country_raw }).eq("discogs_release_id", r.discogs_release_id),
        );
      },
      async () => {
        r.pressing_country_raw = "Unknown";
        await must(db.from("releases").update({ pressing_country_raw: "Unknown" }).eq("discogs_release_id", r.discogs_release_id));
      },
    );
  }
  if (stoppedEarly) return finishStep("fallback");

  // 4. Placing: group copies by result so it's one update per place, not per record.
  const groups = new Map<string, { place_id: string | null; place_source: PlaceSource | null; ids: number[] }>();
  const placed = { system: 0, discogs: 0, manual: 0, unplaced: 0 };
  for (const it of items) {
    const r = it.release;
    const p = resolvePlace({
      current: { place_id: it.place_id, place_source: it.place_source },
      isVariousArtists: r.primary_artist_id === VARIOUS_ARTISTS_ID,
      artistOriginPlaceId: r.artist?.origin_place_id,
      fallbackPlaceId: placeForDiscogsCountry(r.master ? r.master.original_country_raw : r.pressing_country_raw, places),
    });
    placed[p.place_source ?? "unplaced"]++;
    if (p.place_id === it.place_id && p.place_source === it.place_source) continue;
    const key = `${p.place_id}|${p.place_source}`;
    const g = groups.get(key) ?? { place_id: p.place_id, place_source: p.place_source, ids: [] };
    g.ids.push(it.id);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    await must(
      db
        .from("collection_items")
        .update({ place_id: g.place_id, place_source: g.place_source })
        .eq("user_id", userId)
        .in("id", g.ids)
        // Guard against a manual placement saved while this step ran. (neq alone would skip NULLs.)
        .or("place_source.is.null,place_source.neq.manual"),
    );
  }

  // 5. Spotify: after placing, so the globe is ready before previews are. Insert-only, so manual rows stay.
  if (spotify && pendingSpotify().size) {
    // Bad credentials are a setup problem: skip matching (rows stay unmatched for next time), don't mark misses.
    try {
      await spotify.accessToken();
    } catch (e) {
      if (isTransient(e)) return finishStep("spotify", { placed });
      console.error("Spotify sign-in failed; skipping matching", e);
      spotifyOff = true;
    }
  }
  for (const r of pendingSpotify().values()) {
    if (spotifyOff) break;
    if (outOfTime() || stoppedEarly) return finishStep("spotify", { placed });
    await attempt(
      async () => {
        const albumId = await resolveSpotify(spotify!, matchInput(r));
        await saveMatch(db, r.discogs_release_id, albumId);
        r.spotify = { status: albumId ? "found" : "not_found" };
      },
      async (e) => {
        if (e instanceof SpotifyAuthError) {
          spotifyOff = true;
          return;
        }
        await saveMatch(db, r.discogs_release_id, null);
        r.spotify = { status: "not_found" };
      },
    );
  }
  if (stoppedEarly) return finishStep("spotify", { placed });
  return finishStep("done", { placed });
}
