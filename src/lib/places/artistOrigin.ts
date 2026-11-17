import { areaLevel, parentArea, type MbArea, type MbArtist } from "@/lib/musicbrainz/client";
import type { PlaceIndex, PlaceRow } from "./placeIndex";

export type AreaFetcher = (mbid: string) => Promise<MbArea | null>;
export type OriginResult = { placeId: string; newPlaces: PlaceRow[] };

/**
 * Walks a MusicBrainz area up its "part of" chain until it reaches a place we already know
 * (a country, or a city/region saved by an earlier lookup). Returns the most specific place id
 * plus any new region/city rows to save, parents first. null if no country was reached.
 * New rows are only added to `places` by the caller via `commit`, so a rejected walk leaves no trace.
 */
export async function placeForArea(
  start: MbArea,
  places: PlaceIndex,
  fetchArea: AreaFetcher,
): Promise<OriginResult | null> {
  const chain: MbArea[] = [];
  let anchor: string | null = null;
  let cur: MbArea | null = start;

  for (let hops = 0; cur && hops < 8; hops++) {
    const known = places.findByMbid(cur.id);
    if (known) {
      anchor = known.id;
      break;
    }
    const iso1 = cur["iso-3166-1-codes"]?.[0];
    if (iso1) {
      anchor = places.countryIdForIso(iso1);
      break;
    }
    // Artist lookups embed a short area; fetch the full one for its type, codes and parent.
    const full: MbArea | null = cur.relations ? cur : await fetchArea(cur.id);
    if (!full) break;
    const fullIso1 = full["iso-3166-1-codes"]?.[0];
    if (fullIso1 || full.type === "Country") {
      anchor = places.countryIdForIso(fullIso1);
      break;
    }
    chain.push(full);
    cur = parentArea(full);
  }

  if (!anchor) return null;

  // Rows for the walked areas below the anchor, parents first.
  const newPlaces: PlaceRow[] = [];
  let parent = anchor;
  for (const area of chain.reverse()) {
    const iso2 = area["iso-3166-2-codes"]?.[0];
    const id = iso2 && !places.has(iso2) ? iso2 : `mb:${area.id}`;
    const level = areaLevel(area.type);
    newPlaces.push({
      id,
      level: level === "country" ? "region" : level,
      name: area.name,
      parent_id: parent,
      iso_code: iso2 ?? null,
      mbid: area.id,
      lat: null,
      lng: null,
    });
    parent = id;
  }
  return { placeId: parent, newPlaces };
}

/** Country of a result, looking through its not-yet-saved rows as well as the index. */
function countryOfResult(r: OriginResult, places: PlaceIndex): string | null {
  const top = r.newPlaces[0]?.parent_id ?? r.placeId;
  const c = places.countryOf(top);
  return c?.id ?? (places.get(top)?.level === "continent" ? top : null);
}

/**
 * An artist's origin: where they were born / formed (begin-area) when that is inside the country
 * MusicBrainz associates them with, else their main area, else just their country code.
 * Adds any new places to `places` for the chosen result only.
 */
export async function artistOrigin(
  artist: MbArtist,
  places: PlaceIndex,
  fetchArea: AreaFetcher,
): Promise<OriginResult | null> {
  const countryId = places.countryIdForIso(artist.country);
  const commit = (r: OriginResult) => {
    r.newPlaces.forEach((p) => places.add(p));
    return r;
  };

  const begin = artist["begin-area"];
  if (begin) {
    const r = await placeForArea(begin, places, fetchArea);
    if (r && (!countryId || countryOfResult(r, places) === countryId)) return commit(r);
  }
  if (artist.area) {
    const r = await placeForArea(artist.area, places, fetchArea);
    if (r) return commit(r);
  }
  return countryId ? { placeId: countryId, newPlaces: [] } : null;
}
