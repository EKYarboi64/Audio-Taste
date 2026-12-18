import { describe, expect, it } from "vitest";
import { VARIOUS_ARTISTS_ID } from "@/lib/discogs/client";
import type { SpotifyAlbum } from "./client";
import { buildQuery, matchInput, normalize, pickAlbum, relaxedQuery, resolveSpotify, type MatchInput } from "./match";

const album = (id: string, name: string, artists: string[], extra: Partial<SpotifyAlbum> = {}): SpotifyAlbum => ({
  id,
  name,
  album_type: "album",
  artists: artists.map((name) => ({ name })),
  ...extra,
});

const fela: MatchInput = { title: "Zombie", artists: ["Fela Kuti", "Africa 70"], isVariousArtists: false, year: 1976 };

describe("normalize", () => {
  it("drops edition suffixes, asides, accents and punctuation", () => {
    expect(normalize("Abbey Road (Remastered 2009)")).toBe("abbey road");
    expect(normalize("Let It Be - Remastered")).toBe("let it be");
    expect(normalize("Kind Of Blue [Legacy Edition]")).toBe("kind of blue");
    expect(normalize("Expensive Shit - 50th Anniversary Deluxe Edition")).toBe("expensive shit");
    expect(normalize("Os Mutantes")).toBe("os mutantes");
    expect(normalize("Caetano Veloso*")).toBe("caetano veloso");
    expect(normalize("Jorge Ben Jor – África Brasil")).toBe("jorge ben jor africa brasil");
    expect(normalize("Earth, Wind & Fire")).toBe("earth wind and fire");
    expect(normalize("The Meters")).toBe("meters");
  });

  it("keeps the words of a title that is all aside", () => {
    expect(normalize("(Untitled)")).toBe("untitled");
  });
});

describe("matchInput", () => {
  it("uses names and credited names, cleaned, and prefers the original year", () => {
    const input = matchInput({
      title: "Zombie",
      artists: [{ name: "Fela Kuti (2)", anv: "Fela Anikulapo Kuti*" }, { name: "Africa 70", anv: null }],
      primary_artist_id: 1,
      pressing_year: 2013,
      master: { original_year: 1976 },
    });
    expect(input).toEqual({
      title: "Zombie",
      artists: ["Fela Kuti", "Fela Anikulapo Kuti", "Africa 70"],
      isVariousArtists: false,
      year: 1976,
    });
  });

  it("drops artists for Various Artists compilations", () => {
    const input = matchInput({ title: "Nigeria 70", artists: [{ name: "Various" }], primary_artist_id: VARIOUS_ARTISTS_ID, pressing_year: 2001 });
    expect(input).toMatchObject({ artists: [], isVariousArtists: true, year: 2001 });
  });
});

describe("pickAlbum", () => {
  it("treats an edition as the same title, but prefers an exact title over a longer one", () => {
    expect(pickAlbum([album("deluxe", "Zombie (Deluxe Edition)", ["Fela Kuti"])], fela)?.id).toBe("deluxe");
    expect(pickAlbum([album("prefix", "Zombie Live in Berlin", ["Fela Kuti"]), album("exact", "Zombie", ["Fela Kuti"])], fela)?.id).toBe("exact");
    expect(pickAlbum([album("prefix", "Zombie Live in Berlin", ["Fela Kuti"])], fela)?.id).toBe("prefix");
  });

  it("rejects the right title by the wrong artist", () => {
    expect(pickAlbum([album("x", "Zombie", ["The Cranberries"])], fela)).toBeNull();
  });

  it("rejects an unrelated title by the right artist", () => {
    expect(pickAlbum([album("x", "Gentleman", ["Fela Kuti"])], fela)).toBeNull();
  });

  it("matches an artist credited inside a longer name", () => {
    expect(pickAlbum([album("x", "Zombie", ["Fela Kuti & Africa 70"])], fela)?.id).toBe("x");
  });

  it("prefers an album over a single, then the closer year", () => {
    expect(
      pickAlbum([album("single", "Zombie", ["Fela Kuti"], { album_type: "single" }), album("lp", "Zombie", ["Fela Kuti"])], fela)?.id,
    ).toBe("lp");
    expect(
      pickAlbum(
        [album("reissue", "Zombie", ["Fela Kuti"], { release_date: "2013-06-01" }), album("orig", "Zombie", ["Fela Kuti"], { release_date: "1977" })],
        fela,
      )?.id,
    ).toBe("orig");
  });

  it("needs an exact title for Various Artists", () => {
    const va: MatchInput = { title: "Nigeria 70", artists: [], isVariousArtists: true, year: 2001 };
    expect(pickAlbum([album("x", "Nigeria 70 Lagos Jump", ["Various Artists"])], va)).toBeNull();
    expect(pickAlbum([album("y", "Nigeria 70", ["Various Artists"], { album_type: "compilation" })], va)?.id).toBe("y");
  });
});

describe("queries", () => {
  it("builds a field-filtered query and a relaxed one", () => {
    expect(buildQuery(fela)).toBe('album:"Zombie" artist:"Fela Kuti"');
    expect(buildQuery({ ...fela, title: 'The "Best" (Remastered)' })).toBe('album:"The Best" artist:"Fela Kuti"');
    expect(buildQuery({ title: "Nigeria 70", artists: [], isVariousArtists: true, year: null })).toBe('album:"Nigeria 70"');
    expect(relaxedQuery(fela)).toBe("Zombie Fela Kuti");
  });
});

describe("resolveSpotify", () => {
  it("retries with the relaxed query only when the first finds nothing", async () => {
    const queries: string[] = [];
    const id = await resolveSpotify(
      {
        searchAlbums: async (q) => {
          queries.push(q);
          return queries.length === 1 ? [] : [album("hit", "Zombie", ["Fela Kuti"])];
        },
      },
      fela,
    );
    expect(id).toBe("hit");
    expect(queries).toEqual(['album:"Zombie" artist:"Fela Kuti"', "Zombie Fela Kuti"]);
  });

  it("makes one call when the first search returns candidates, even if none match", async () => {
    let calls = 0;
    const id = await resolveSpotify({ searchAlbums: async () => (calls++, [album("x", "Other", ["Someone"])]) }, fela);
    expect(id).toBeNull();
    expect(calls).toBe(1);
  });
});
