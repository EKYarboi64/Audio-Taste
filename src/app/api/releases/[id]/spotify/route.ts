import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAllowedUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchInput, resolveSpotify, type ReleaseForMatch } from "@/lib/spotify/match";
import { saveMatch, spotifyClient, type SpotifyStatus } from "@/lib/spotify/server";

const ReleaseId = z.coerce.number().int().positive();

/**
 * Fallback for a release the import hasn't matched yet: finds its Spotify album once and stores it.
 * The usual click path never calls this, because place_records already returns the match.
 */
export async function POST(_request: NextRequest, ctx: RouteContext<"/api/releases/[id]/spotify">) {
  const user = await getAllowedUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const id = ReleaseId.safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid release id" }, { status: 400 });
  const releaseId = id.data;

  // Admin client because release_spotify is server-written; every read below is scoped to this user's copy.
  const db = createAdminClient();
  const owned = await db.from("collection_items").select("id").eq("user_id", user.id).eq("release_id", releaseId).limit(1);
  if (owned.error) return NextResponse.json({ error: owned.error.message }, { status: 500 });
  if (!owned.data.length) return NextResponse.json({ error: "Not in your collection" }, { status: 404 });

  const existing = await db
    .from("release_spotify")
    .select("spotify_album_id, status")
    .eq("discogs_release_id", releaseId)
    .maybeSingle();
  if (existing.error) return NextResponse.json({ error: existing.error.message }, { status: 500 });
  if (existing.data) return NextResponse.json({ spotify_album_id: existing.data.spotify_album_id, spotify_status: existing.data.status });

  const spotify = spotifyClient();
  if (!spotify) return NextResponse.json({ error: "Spotify isn't set up yet" }, { status: 503 });

  const release = await db
    .from("releases")
    .select("title, artists, primary_artist_id, pressing_year, master:masters(original_year)")
    .eq("discogs_release_id", releaseId)
    .single();
  if (release.error) return NextResponse.json({ error: release.error.message }, { status: 500 });

  let albumId: string | null;
  try {
    albumId = await resolveSpotify(spotify, matchInput(release.data as unknown as ReleaseForMatch));
  } catch (e) {
    // Nothing saved, so a later click (or the next import) tries again.
    console.error("Spotify lookup failed", e);
    return NextResponse.json({ error: "Spotify lookup failed" }, { status: 502 });
  }
  await saveMatch(db, releaseId, albumId);
  const status: SpotifyStatus = albumId ? "found" : "not_found";
  return NextResponse.json({ spotify_album_id: albumId, spotify_status: status });
}
