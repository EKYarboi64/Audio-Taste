import { cleanArtistName, VARIOUS_ARTISTS_ID } from "@/lib/discogs/client";
import type { SpotifyAlbum } from "./client";

export type MatchInput = {
  title: string;
  /** Artist names (as named and as credited); empty for "Various Artists". */
  artists: string[];
  isVariousArtists: boolean;
  /** Original year when known, else the pressing year. Only breaks ties. */
  year: number | null;
};

/** The release columns matching needs, as stored in `releases` (+ the master's original year). */
export type ReleaseForMatch = {
  title: string;
  artists: { name: string; anv?: string | null }[] | null;
  primary_artist_id: number | null;
  pressing_year: number | null;
  master?: { original_year: number | null } | null;
};

export function matchInput(r: ReleaseForMatch): MatchInput {
  const isVariousArtists = r.primary_artist_id === VARIOUS_ARTISTS_ID;
  const names = isVariousArtists
    ? []
    : (r.artists ?? []).flatMap((a) => [a.name, a.anv ?? ""]).map((n) => cleanArtistName(n.replace(/\*+$/, ""))).filter(Boolean);
  return {
    title: r.title,
    artists: [...new Set(names)],
    isVariousArtists,
    year: r.master?.original_year || r.pressing_year || null,
  };
}

// Edition words Spotify appends to titles (" - Remastered 2009") that the Discogs title won't have.
const EDITION =
  /\s+-\s+[^-]*\b(remaster(ed)?|deluxe|edition|version|anniversary|expanded|mono|stereo|reissue|bonus|mix)\b.*$/i;

/** Lowercase, no accents, no "(…)"/"[…]" asides or edition suffixes, punctuation folded to spaces. */
export function normalize(s: string): string {
  const base = s
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\*+/g, "");
  const fold = (t: string) =>
    t
      .replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/^the /, "");
  const stripped = fold(base.replace(EDITION, "").replace(/[([][^)\]]*[)\]]/g, " "));
  // A title that is all aside, e.g. "(Untitled)", keeps its words.
  return stripped || fold(base);
}

function titleScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 2;
  // "Expensive Shit" vs "Expensive Shit Deluxe Edition"; whole words only.
  if (a.startsWith(b + " ") || b.startsWith(a + " ")) return 1;
  return 0;
}

function artistMatches(candidate: SpotifyAlbum, wanted: string[]): boolean {
  const theirs = candidate.artists.map((a) => normalize(a.name));
  return wanted.some((w) => {
    const n = normalize(w);
    if (!n) return false;
    return theirs.some((t) => t === n || (n.length >= 4 && (` ${t} `.includes(` ${n} `) || ` ${n} `.includes(` ${t} `))));
  });
}

/** The best acceptable album, or null. Titles must agree and (except compilations) an artist must match. */
export function pickAlbum(candidates: SpotifyAlbum[], input: MatchInput): SpotifyAlbum | null {
  const title = normalize(input.title);
  let best: { album: SpotifyAlbum; score: number } | null = null;
  for (const album of candidates) {
    const ts = titleScore(title, normalize(album.name));
    if (ts === 0) continue;
    if (input.isVariousArtists) {
      if (ts !== 2) continue; // no artist to check, so the title must be exact
    } else if (!artistMatches(album, input.artists)) continue;

    let score = ts;
    if (album.album_type === (input.isVariousArtists ? "compilation" : "album")) score += 0.5;
    const year = Number(album.release_date?.slice(0, 4));
    if (input.year && year) score -= Math.min(Math.abs(year - input.year), 30) / 100;
    if (!best || score > best.score) best = { album, score };
  }
  return best?.album ?? null;
}

const quoteSafe = (s: string) => s.replace(/"/g, " ").replace(/\s+/g, " ").trim();
/** Title without "(…)"/"[…]" asides, which only narrow Spotify's search. */
const searchTitle = (t: string) => quoteSafe(t.replace(/[([][^)\]]*[)\]]/g, " ")) || quoteSafe(t);

/** Field-filtered query: `album:"Zombie" artist:"Fela Kuti"`. */
export function buildQuery(input: MatchInput): string {
  const album = `album:"${searchTitle(input.title)}"`;
  const artist = input.artists[0];
  return input.isVariousArtists || !artist ? album : `${album} artist:"${quoteSafe(artist)}"`;
}

/** Plain-text fallback for when the filtered query finds nothing. */
export function relaxedQuery(input: MatchInput): string {
  return [searchTitle(input.title), input.artists[0] ? quoteSafe(input.artists[0]) : ""].filter(Boolean).join(" ");
}

export type AlbumSearch = { searchAlbums(q: string): Promise<SpotifyAlbum[]> };

/** Spotify album ID for a release, or null. One search, plus one relaxed retry only when it finds nothing. */
export async function resolveSpotify(client: AlbumSearch, input: MatchInput): Promise<string | null> {
  let candidates = await client.searchAlbums(buildQuery(input));
  if (candidates.length === 0) candidates = await client.searchAlbums(relaxedQuery(input));
  return pickAlbum(candidates, input)?.id ?? null;
}
