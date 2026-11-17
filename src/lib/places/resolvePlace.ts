export type PlaceSource = "system" | "discogs" | "manual";
export type Placement =
  | { place_id: string; place_source: PlaceSource }
  | { place_id: null; place_source: null };

export const UNPLACED: Placement = { place_id: null, place_source: null };

/**
 * Where a record sits on the globe. Order: a manual choice is never overridden; then the
 * artist's origin from MusicBrainz ('system'); then the country of the album's first release
 * on Discogs ('discogs'); otherwise Unplaced. Compilations by "Various" skip the artist step.
 */
export function resolvePlace(input: {
  current?: { place_id: string | null; place_source: PlaceSource | null };
  isVariousArtists: boolean;
  artistOriginPlaceId: string | null | undefined;
  fallbackPlaceId: string | null | undefined;
}): Placement {
  if (input.current?.place_source === "manual" && input.current.place_id) {
    return { place_id: input.current.place_id, place_source: "manual" };
  }
  if (!input.isVariousArtists && input.artistOriginPlaceId) {
    return { place_id: input.artistOriginPlaceId, place_source: "system" };
  }
  if (input.fallbackPlaceId) return { place_id: input.fallbackPlaceId, place_source: "discogs" };
  return UNPLACED;
}
