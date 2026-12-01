import { describe as group, expect, it } from "vitest";
import {
  NO_FILTERS,
  describe,
  isActive,
  parseCollectionFilter,
  toQueryString,
  toRpcArgs,
  type CollectionFilter,
} from "./collectionFilter";

const MAX = 2026;
const parse = (qs: string) => parseCollectionFilter(new URLSearchParams(qs), MAX);

group("collectionFilter", () => {
  it("is inactive with no params", () => {
    expect(parse("")).toEqual(NO_FILTERS);
    expect(isActive(parse(""))).toBe(false);
    expect(toQueryString(NO_FILTERS)).toBe("");
    expect(describe(NO_FILTERS)).toBe("Everything");
  });

  it("round-trips year and genre together", () => {
    const f: CollectionFilter = {
      year: { basis: "pressing", from: null, to: null, decades: [1970] },
      genre: [
        { name: "Folk, World, & Country", styles: [] },
        { name: "Funk / Soul", styles: ["Afrobeat", "Rhythm & Blues"] },
      ],
    };
    expect(parse(toQueryString(f))).toEqual(f);
  });

  it("writes a readable genres list, keeping & encoded", () => {
    expect(toQueryString({ ...NO_FILTERS, genre: [{ name: "Funk / Soul", styles: ["Afrobeat", "Rhythm & Blues"] }] })).toBe(
      "genres=Funk+/+Soul|Afrobeat|Rhythm+%26+Blues",
    );
    expect(toQueryString(parse("decades=1960,1990&genres=Jazz;Rock"))).toBe(
      "basis=original&decades=1960,1990&genres=Jazz;Rock",
    );
  });

  it("keeps the genre filter when only the year changes", () => {
    const f = parse("decades=1970&genres=Jazz");
    const next = { ...f, year: { ...f.year, decades: [1980] } };
    expect(parse(toQueryString(next)).genre).toEqual([{ name: "Jazz", styles: [] }]);
  });

  it("is active with only a genre, and merges RPC args", () => {
    const f = parse("genres=Jazz|Fusion");
    expect(isActive(f)).toBe(true);
    expect(toRpcArgs(f)).toEqual({
      p_year_basis: "original",
      p_year_from: null,
      p_year_to: null,
      p_decades: null,
      p_genres: { Jazz: ["Fusion"] },
    });
  });

  it("describes active filters together", () => {
    expect(describe(parse("decades=1970&genres=Jazz"))).toBe("1970s · original year · Jazz");
    expect(describe(parse("genres=Jazz"))).toBe("Jazz");
  });
});
