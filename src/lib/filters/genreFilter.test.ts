import { describe as group, expect, it } from "vitest";
import {
  MAX_GENRES,
  MAX_STYLES,
  NO_GENRES,
  describeGenres,
  groupGenreOptions,
  isGenreActive,
  isOfferable,
  normalizeGenres,
  parseGenreFilter,
  serializeGenres,
  toGenreRpcArgs,
  toggleGenre,
  toggleStyle,
  type GenreFilter,
} from "./genreFilter";

const parse = (genres: string) => parseGenreFilter(new URLSearchParams({ genres }));

group("parseGenreFilter", () => {
  it("is inactive with no param", () => {
    expect(parseGenreFilter(new URLSearchParams())).toEqual(NO_GENRES);
    expect(isGenreActive(parse(""))).toBe(false);
  });

  it("reads genres, each with optional styles, sorted", () => {
    expect(parse("Jazz;Funk / Soul|Highlife|Afrobeat")).toEqual([
      { name: "Funk / Soul", styles: ["Afrobeat", "Highlife"] },
      { name: "Jazz", styles: [] },
    ]);
  });

  it("keeps commas, slashes and ampersands inside names", () => {
    expect(parse("Folk, World, & Country|Rhythm & Blues")).toEqual([
      { name: "Folk, World, & Country", styles: ["Rhythm & Blues"] },
    ]);
  });

  it("accepts a plain searchParams object (array values take the first)", () => {
    expect(parseGenreFilter({ genres: ["Jazz", "Rock"] })).toEqual([{ name: "Jazz", styles: [] }]);
  });

  it("ignores junk: empty parts, a style with no genre, trailing pipes, whitespace", () => {
    expect(parse(";;|Afrobeat; Jazz |; ;")).toEqual([{ name: "Jazz", styles: [] }]);
    expect(parse(" ; | ")).toEqual(NO_GENRES);
  });

  it("merges a repeated genre, and the whole genre wins over picked styles", () => {
    expect(parse("Jazz|Fusion;Jazz|Bop;Jazz|Fusion")).toEqual([{ name: "Jazz", styles: ["Bop", "Fusion"] }]);
    expect(parse("Jazz|Fusion;Jazz")).toEqual([{ name: "Jazz", styles: [] }]);
    expect(parse("Jazz;Jazz|Fusion")).toEqual([{ name: "Jazz", styles: [] }]);
  });

  it("caps genre count, style count and name length", () => {
    const many = Array.from({ length: MAX_GENRES + 5 }, (_, i) => `G${String(i).padStart(2, "0")}`).join(";");
    expect(parse(many)).toHaveLength(MAX_GENRES);
    const styles = Array.from({ length: MAX_STYLES + 5 }, (_, i) => `S${String(i).padStart(2, "0")}`).join("|");
    expect(parse(`Jazz|${styles}`)[0].styles).toHaveLength(MAX_STYLES);
    expect(parse(`${"x".repeat(65)};Jazz|${"y".repeat(65)}`)).toEqual([{ name: "Jazz", styles: [] }]);
  });
});

group("reserved characters", () => {
  it("are never offered", () => {
    expect(isOfferable("Funk / Soul")).toBe(true);
    expect(isOfferable("Folk, World, & Country")).toBe(true);
    expect(isOfferable("A;B")).toBe(false);
    expect(isOfferable("A|B")).toBe(false);
    expect(isOfferable("  ")).toBe(false);
  });

  it("are dropped before serializing, so they can't corrupt the list", () => {
    const f: GenreFilter = [
      { name: "Bad;Genre", styles: [] },
      { name: "Jazz", styles: ["Bad|Style", "Fusion"] },
    ];
    expect(serializeGenres(f)).toBe("Jazz|Fusion");
  });
});

group("serializeGenres", () => {
  it("round-trips", () => {
    for (const f of [
      [{ name: "Jazz", styles: [] }],
      [
        { name: "Folk, World, & Country", styles: [] },
        { name: "Funk / Soul", styles: ["Afrobeat", "Rhythm & Blues"] },
      ],
    ] satisfies GenreFilter[]) {
      expect(parse(serializeGenres(f))).toEqual(f);
    }
  });

  it("is empty when inactive", () => {
    expect(serializeGenres(NO_GENRES)).toBe("");
  });
});

group("toGenreRpcArgs / describeGenres", () => {
  it("sends null when inactive, else a genre → styles object", () => {
    expect(toGenreRpcArgs(NO_GENRES)).toEqual({ p_genres: null });
    expect(toGenreRpcArgs(parse("Jazz;Funk / Soul|Afrobeat"))).toEqual({
      p_genres: { "Funk / Soul": ["Afrobeat"], Jazz: [] },
    });
  });

  it("labels filters", () => {
    expect(describeGenres(NO_GENRES)).toBe("All genres");
    expect(describeGenres(parse("Jazz;Funk / Soul|Afrobeat|Highlife"))).toBe("Funk / Soul (Afrobeat, Highlife), Jazz");
  });
});

group("toggleGenre / toggleStyle", () => {
  it("adds and removes a whole genre, dropping its styles", () => {
    const one = toggleGenre(NO_GENRES, "Jazz");
    expect(one).toEqual([{ name: "Jazz", styles: [] }]);
    const two = toggleGenre(toggleStyle(one, "Jazz", "Fusion"), "Rock");
    expect(two).toEqual([
      { name: "Jazz", styles: ["Fusion"] },
      { name: "Rock", styles: [] },
    ]);
    expect(toggleGenre(two, "Jazz")).toEqual([{ name: "Rock", styles: [] }]);
  });

  it("toggles styles only under the given genre", () => {
    const f = normalizeGenres([
      { name: "Jazz", styles: [] },
      { name: "Rock", styles: [] },
    ]);
    const picked = toggleStyle(f, "Jazz", "Fusion");
    expect(picked).toEqual([
      { name: "Jazz", styles: ["Fusion"] },
      { name: "Rock", styles: [] },
    ]);
    expect(toggleStyle(picked, "Jazz", "Fusion")).toEqual(f);
  });
});

group("groupGenreOptions", () => {
  it("nests styles under genres, largest first, ties by name", () => {
    expect(
      groupGenreOptions([
        { genre: "Jazz", style: "Fusion", record_count: 3 },
        { genre: "Jazz", style: null, record_count: "34" },
        { genre: "Funk / Soul", style: null, record_count: 79 },
        { genre: "Funk / Soul", style: "Disco", record_count: 5 },
        { genre: "Funk / Soul", style: "Afrobeat", record_count: 5 },
        { genre: "Funk / Soul", style: "Soul", record_count: 20 },
        { genre: "Funk / Soul", style: "Bad|Style", record_count: 1 },
        { genre: "Bad;Genre", style: null, record_count: 9 },
      ]),
    ).toEqual([
      {
        name: "Funk / Soul",
        count: 79,
        styles: [
          { name: "Soul", count: 20 },
          { name: "Afrobeat", count: 5 },
          { name: "Disco", count: 5 },
        ],
      },
      { name: "Jazz", count: 34, styles: [{ name: "Fusion", count: 3 }] },
    ]);
  });
});
