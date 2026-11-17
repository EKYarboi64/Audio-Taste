import { describe, expect, it } from "vitest";
import type { MbArea } from "@/lib/musicbrainz/client";
import { artistOrigin } from "./artistOrigin";
import { placeForDiscogsCountry } from "./discogsCountry";
import { PlaceIndex, type PlaceRow } from "./placeIndex";
import { resolvePlace } from "./resolvePlace";

const row = (id: string, level: PlaceRow["level"], name: string, parent_id: string | null, iso_code: string | null = null): PlaceRow => ({
  id, level, name, parent_id, iso_code, mbid: null,
});

// A slice of the seeded places table.
const seed = () =>
  new PlaceIndex([
    row("C-EUROPE", "continent", "Europe", null),
    row("C-SCANDINAVIA", "continent", "Scandinavia", "C-EUROPE"),
    row("C-AFRICA", "continent", "Africa", null),
    row("C-WEST-AFRICA", "continent", "West Africa", "C-AFRICA"),
    row("GB", "country", "United Kingdom", "C-EUROPE", "GB"),
    row("DE", "country", "Germany", "C-EUROPE", "DE"),
    row("NG", "country", "Nigeria", "C-WEST-AFRICA", "NG"),
    row("JM", "country", "Jamaica", null, "JM"),
    row("CI", "country", "Côte d'Ivoire", "C-WEST-AFRICA", "CI"),
    row("TZ", "country", "Tanzania", null, "TZ"),
    row("H-SU", "country", "Soviet Union", "C-EUROPE", "SU"),
  ]);

describe("resolvePlace", () => {
  const base = { isVariousArtists: false, artistOriginPlaceId: "NG", fallbackPlaceId: "GB" };

  it("prefers the artist's origin", () => {
    expect(resolvePlace(base)).toEqual({ place_id: "NG", place_source: "system" });
  });
  it("falls back to the Discogs first-release country", () => {
    expect(resolvePlace({ ...base, artistOriginPlaceId: null })).toEqual({ place_id: "GB", place_source: "discogs" });
  });
  it("is Unplaced when neither is known", () => {
    expect(resolvePlace({ ...base, artistOriginPlaceId: null, fallbackPlaceId: null })).toEqual({ place_id: null, place_source: null });
  });
  it("skips the artist step for Various Artists compilations", () => {
    expect(resolvePlace({ ...base, isVariousArtists: true })).toEqual({ place_id: "GB", place_source: "discogs" });
  });
  it("never overrides a manual placement", () => {
    expect(resolvePlace({ ...base, current: { place_id: "JM", place_source: "manual" } })).toEqual({ place_id: "JM", place_source: "manual" });
  });
  it("re-derives system placements", () => {
    expect(resolvePlace({ ...base, current: { place_id: "GB", place_source: "discogs" } })).toEqual({ place_id: "NG", place_source: "system" });
  });
});

describe("placeForDiscogsCountry", () => {
  const places = seed();
  it.each([
    ["UK", "GB"],
    ["Germany", "DE"],
    ["Nigeria", "NG"],
    ["Ivory Coast", "CI"],
    ["Cote d'Ivoire", "CI"],
    ["USSR", "H-SU"],
    ["Europe", "C-EUROPE"],
    ["UK & Europe", "C-EUROPE"],
    ["Scandinavia", "C-SCANDINAVIA"],
    ["Worldwide", null],
    ["Unknown", null],
    ["", null],
    [null, null],
    ["UK, Europe & US", null],
    ["Atlantis", null],
  ])("%s -> %s", (raw, expected) => {
    expect(placeForDiscogsCountry(raw, places)).toBe(expected);
  });
});

describe("artistOrigin", () => {
  // Abeokuta (city) -> Ogun State (subdivision) -> Nigeria
  const areas: Record<string, MbArea> = {
    abeokuta: {
      id: "abeokuta", name: "Abeokuta", type: "City",
      relations: [{ type: "part of", direction: "backward", area: { id: "ogun", name: "Ogun" } }],
    },
    ogun: {
      id: "ogun", name: "Ogun", type: "Subdivision", "iso-3166-2-codes": ["NG-OG"],
      relations: [
        { type: "part of", direction: "backward", area: { id: "nigeria", name: "Nigeria", "iso-3166-1-codes": ["NG"] } },
        { type: "part of", direction: "forward", area: { id: "abeokuta", name: "Abeokuta" } },
      ],
    },
    stonetown: {
      id: "stonetown", name: "Stone Town", type: "City",
      relations: [{ type: "part of", direction: "backward", area: { id: "tz", name: "Tanzania", "iso-3166-1-codes": ["TZ"] } }],
    },
  };
  const fetched: string[] = [];
  const fetchArea = async (id: string) => {
    fetched.push(id);
    return areas[id] ?? null;
  };

  it("walks a city up to its country and creates the region and city places", async () => {
    const places = seed();
    const r = await artistOrigin(
      { id: "fela", name: "Fela Kuti", country: "NG", area: { id: "nigeria", name: "Nigeria", "iso-3166-1-codes": ["NG"] }, "begin-area": { id: "abeokuta", name: "Abeokuta" } },
      places,
      fetchArea,
    );
    expect(r?.placeId).toBe("mb:abeokuta");
    expect(r?.newPlaces.map((p) => [p.id, p.level, p.parent_id])).toEqual([
      ["NG-OG", "region", "NG"],
      ["mb:abeokuta", "city", "NG-OG"],
    ]);
    expect(places.countryOf("mb:abeokuta")?.id).toBe("NG");
  });

  it("reuses a known city without calling MusicBrainz again", async () => {
    const places = seed();
    await artistOrigin({ id: "a", name: "A", country: "NG", "begin-area": { id: "abeokuta", name: "Abeokuta" } }, places, fetchArea);
    fetched.length = 0;
    const r = await artistOrigin({ id: "b", name: "B", country: "NG", "begin-area": { id: "abeokuta", name: "Abeokuta" } }, places, fetchArea);
    expect(r).toEqual({ placeId: "mb:abeokuta", newPlaces: [] });
    expect(fetched).toEqual([]);
  });

  it("uses the main area when the birthplace is in another country", async () => {
    const places = seed();
    const r = await artistOrigin(
      { id: "fm", name: "Freddie Mercury", country: "GB", area: { id: "uk", name: "United Kingdom", "iso-3166-1-codes": ["GB"] }, "begin-area": { id: "stonetown", name: "Stone Town" } },
      places,
      fetchArea,
    );
    expect(r).toEqual({ placeId: "GB", newPlaces: [] });
    expect(places.findByMbid("stonetown")).toBeUndefined();
  });

  it("falls back to the bare country code, and returns null with nothing to go on", async () => {
    expect(await artistOrigin({ id: "x", name: "X", country: "JM" }, seed(), fetchArea)).toEqual({ placeId: "JM", newPlaces: [] });
    expect(await artistOrigin({ id: "y", name: "Y", country: "XW" }, seed(), fetchArea)).toBeNull();
  });
});
