"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { WorldMap, type PlaceCount } from "@/components/WorldMap";
import { FilterPanel } from "@/components/FilterPanel";
import { SpotifyPreview, warmSpotify } from "@/components/SpotifyPreview";
import type { PlaceRecord } from "@/app/api/records/route";
import { describe, isActive, toQueryString, type CollectionFilter } from "@/lib/filters/collectionFilter";
import type { GenreOption } from "@/lib/filters/genreFilter";

// Tagged with the place + filter it was fetched for, so a stale result shows as loading.
type RecordsState =
  | { key: string; status: "error"; message: string }
  | { key: string; status: "done"; records: PlaceRecord[] };

// The release picked for a preview, tagged with the records list it came from.
type Picked = { key: string; itemId: number };
// A failed fallback lookup for a release the import hasn't matched yet (no entry = still loading).
type LookupError = { releaseId: number; message: string };

const spotifySearchUrl = (r: PlaceRecord) =>
  `https://open.spotify.com/search/${encodeURIComponent(`${r.artists_display} ${r.title}`)}`;

/** The world map plus a side panel that shows either every place, or the records in the selected one. */
export function CollectionView({
  counts,
  total,
  unplaced,
  hiddenUnknownYear,
  hiddenUnknownGenre,
  filter,
  genreOptions,
  maxYear,
}: {
  counts: PlaceCount[];
  total: number;
  unplaced: number;
  hiddenUnknownYear: number;
  hiddenUnknownGenre: number;
  filter: CollectionFilter;
  genreOptions: GenreOption[];
  maxYear: number;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [records, setRecords] = useState<RecordsState | null>(null);
  const panel = useRef<HTMLElement>(null);

  const byId = useMemo(() => new Map(counts.map((c) => [c.place_id, c])), [counts]);
  const sorted = useMemo(() => [...counts].sort((a, b) => b.record_count - a.record_count), [counts]);
  const filterQs = toQueryString(filter);
  const filtered = isActive(filter);

  // A newly applied filter can leave the selected place with no records: drop back to the place list.
  if (selectedId && !byId.has(selectedId)) setSelectedId(null);
  const selected = selectedId ? byId.get(selectedId) ?? null : null;
  const recordsKey = `${selectedId}|${filterQs}`;
  const current = records?.key === recordsKey ? records : null;

  // A preview belongs to one records list: changing place or filter drops it.
  const [picked, setPicked] = useState<Picked | null>(null);
  const [lookupError, setLookupError] = useState<LookupError | null>(null);
  const pickedRecord =
    picked?.key === recordsKey && current?.status === "done"
      ? current.records.find((r) => r.item_id === picked.itemId) ?? null
      : null;
  const pickedError = lookupError && lookupError.releaseId === pickedRecord?.release_id ? lookupError : null;

  const select = useCallback((placeId: string | null) => setSelectedId(placeId), []);

  // Records are showing: warm Spotify's connection and API script before the first click.
  const hasRecords = current?.status === "done" && current.records.length > 0;
  useEffect(() => {
    if (hasRecords) warmSpotify();
  }, [hasRecords]);

  // Only for a release the import hasn't matched yet: one request, then the answer is kept in `records`.
  const needsLookup = pickedRecord?.spotify_status === null ? pickedRecord.release_id : null;
  useEffect(() => {
    if (needsLookup == null) return;
    const releaseId = needsLookup;
    const controller = new AbortController();
    fetch(`/api/releases/${releaseId}/spotify`, { method: "POST", signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
        const patch = (r: PlaceRecord) =>
          r.release_id === releaseId ? { ...r, spotify_album_id: body.spotify_album_id, spotify_status: body.spotify_status } : r;
        setRecords((prev) => (prev?.status === "done" ? { ...prev, records: prev.records.map(patch) } : prev));
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setLookupError({ releaseId, message: e instanceof Error ? e.message : "Lookup failed" });
      });
    return () => controller.abort();
  }, [needsLookup]);

  useEffect(() => {
    panel.current?.scrollTo({ top: 0 });
    if (!selectedId) return;
    const key = `${selectedId}|${filterQs}`;
    const controller = new AbortController();
    const qs = new URLSearchParams(filterQs);
    qs.set("place", selectedId);
    fetch(`/api/records?${qs}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
        setRecords({ key, status: "done", records: body.records });
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setRecords({ key, status: "error", message: e instanceof Error ? e.message : "Couldn't load records" });
      });
    return () => controller.abort();
  }, [selectedId, filterQs]);

  const back = () => {
    select(null);
    panel.current?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="relative min-h-[60vh] flex-1 md:min-h-0">
        <WorldMap counts={counts} selectedId={selectedId} onSelect={select} />
        <FilterPanel filter={filter} maxYear={maxYear} genreOptions={genreOptions} />
      </div>
      {/* Keyboard / screen-reader friendly view of the same data. */}
      <aside
        ref={panel}
        tabIndex={-1}
        className="max-h-[40vh] overflow-y-auto border-t border-zinc-200 text-sm outline-none md:max-h-none md:w-72 md:border-l md:border-t-0 dark:border-zinc-800"
      >
        {selected ? (
          <>
            <div className="sticky top-0 border-b border-zinc-200 bg-background px-4 py-2 dark:border-zinc-800">
              <button type="button" onClick={back} className="mb-1 text-zinc-500 underline-offset-2 hover:underline">
                ← All places
              </button>
              <h2 className="font-medium">
                {selected.name}{" "}
                <span className="font-normal tabular-nums text-zinc-500">
                  · {selected.record_count} record{selected.record_count === 1 ? "" : "s"}
                </span>
              </h2>
              {filtered && <p className="text-zinc-500">{describe(filter)}</p>}
            </div>
            <div className="p-4" aria-live="polite">
              {!current && <p className="text-zinc-500">Loading…</p>}
              {current?.status === "error" && (
                <p role="alert" className="text-red-600">Couldn&apos;t load records: {current.message}</p>
              )}
              {current?.status === "done" && (
                <ul className="flex flex-col gap-3">
                  {current.records.map((r) => (
                    <li key={r.item_id}>
                      <button
                        type="button"
                        aria-pressed={pickedRecord?.item_id === r.item_id}
                        onClick={() => setPicked({ key: recordsKey, itemId: r.item_id })}
                        className="flex w-full items-center gap-3 rounded p-1 text-left hover:bg-zinc-100 aria-pressed:bg-zinc-100 dark:hover:bg-zinc-900 dark:aria-pressed:bg-zinc-900"
                      >
                        {r.thumb_url ? (
                          <Image
                            src={r.thumb_url}
                            alt=""
                            width={40}
                            height={40}
                            className="size-10 shrink-0 rounded object-cover"
                          />
                        ) : (
                          <span aria-hidden className="block size-10 shrink-0 rounded bg-zinc-200 dark:bg-zinc-800" />
                        )}
                        <span className="block min-w-0">
                          <span className="block truncate font-medium" title={r.title}>{r.title}</span>
                          <span className="block truncate text-zinc-500" title={r.artists_display}>
                            {r.artists_display}
                            {r.year ? <span className="tabular-nums"> · {r.year}</span> : null}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {pickedRecord && (
              <div
                aria-live="polite"
                className="sticky bottom-0 border-t border-zinc-200 bg-background px-4 py-3 dark:border-zinc-800"
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <p className="min-w-0 truncate font-medium" title={pickedRecord.title}>{pickedRecord.title}</p>
                  <button
                    type="button"
                    onClick={() => setPicked(null)}
                    aria-label="Close preview"
                    className="shrink-0 text-zinc-500 hover:text-foreground"
                  >
                    ✕
                  </button>
                </div>
                {pickedRecord.spotify_album_id ? (
                  <SpotifyPreview albumId={pickedRecord.spotify_album_id} />
                ) : pickedRecord.spotify_status === "not_found" ? (
                  <p className="text-zinc-500">
                    Not found on Spotify.{" "}
                    <a href={spotifySearchUrl(pickedRecord)} target="_blank" rel="noreferrer" className="underline">
                      Search Spotify
                    </a>
                  </p>
                ) : pickedError ? (
                  <p role="alert" className="text-red-600">Couldn&apos;t find it on Spotify: {pickedError.message}</p>
                ) : (
                  <p className="text-zinc-500">Finding it on Spotify…</p>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="p-4" aria-live="polite">
            <p className="font-medium">
              {total} record{total === 1 ? "" : "s"}
              {filtered && <span className="font-normal text-zinc-500"> · {describe(filter)}</span>}
            </p>
            {!!unplaced && <p className="text-amber-700 dark:text-amber-400">{unplaced} unplaced</p>}
            {filtered && !!hiddenUnknownYear && (
              <p className="text-zinc-500">
                {hiddenUnknownYear} record{hiddenUnknownYear === 1 ? "" : "s"} with unknown year hidden
              </p>
            )}
            {filtered && !!hiddenUnknownGenre && (
              <p className="text-zinc-500">
                {hiddenUnknownGenre} record{hiddenUnknownGenre === 1 ? "" : "s"} with unknown genre hidden
              </p>
            )}
            {filtered && total === 0 && <p className="mt-3 text-zinc-500">No records match this filter.</p>}
            <ul className="mt-3 flex flex-col gap-1">
              {sorted.map((r) => (
                <li key={r.place_id}>
                  <button
                    type="button"
                    onClick={() => select(r.place_id)}
                    className="flex w-full justify-between gap-2 rounded px-1 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    <span>{r.name}</span>
                    <span className="tabular-nums text-zinc-500">{r.record_count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}
