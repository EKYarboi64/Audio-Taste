import { get, type ParamSource } from "./params";

/**
 * The globe's genre filter (PRD F7). In the URL it is one list:
 * `/?genres=Jazz;Funk / Soul|Afrobeat|Highlife;Folk, World, & Country`
 *
 * - `;` separates genres. `|` separates a genre from the styles picked under it, and the styles from each other.
 *   Commas can't be the separator: Discogs has "Folk, World, & Country".
 * - A record matches if it has ANY selected genre. A genre with styles picked only matches records that also
 *   have one of those styles. A genre with none picked matches the whole genre.
 * - Styles live under the genre they were picked from, because one style (e.g. "Fusion") can appear on
 *   records of several genres, and picking it under Jazz must not narrow Rock.
 * - `;` and `|` are reserved: a genre or style containing either is never offered or serialized.
 */
export type GenreSelection = { name: string; styles: string[] };
/** Sorted by name, styles sorted and de-duplicated. Empty = no filter. */
export type GenreFilter = GenreSelection[];

export const NO_GENRES: GenreFilter = [];
export const MAX_GENRES = 20;
export const MAX_STYLES = 50;
export const MAX_NAME = 64;
const RESERVED = /[;|]/;

/** Plain code-point order, so server and browser always sort the same way. */
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** True if a genre/style name can be used in the filter (non-empty, not too long, no reserved characters). */
export function isOfferable(name: string): boolean {
  const n = name.trim();
  return n.length > 0 && n.length <= MAX_NAME && !RESERVED.test(n);
}

/**
 * Clean up a selection: trim, drop unusable names, cap the counts, merge repeated genres, and sort.
 * When a genre appears twice and either copy has no styles, the whole genre wins.
 */
export function normalizeGenres(input: readonly GenreSelection[]): GenreFilter {
  const picked = new Map<string, Set<string> | null>(); // null = the whole genre
  for (const entry of input) {
    const name = entry.name.trim();
    if (!isOfferable(name)) continue;
    if (!picked.has(name) && picked.size >= MAX_GENRES) continue;
    const styles = entry.styles.map((s) => s.trim()).filter(isOfferable);
    const prev = picked.get(name);
    if (prev === null) continue;
    if (!styles.length) picked.set(name, null);
    else picked.set(name, new Set([...(prev ?? []), ...styles]));
  }
  return [...picked]
    .sort(([a], [b]) => byName(a, b))
    .map(([name, styles]) => ({ name, styles: styles ? [...styles].sort(byName).slice(0, MAX_STYLES) : [] }));
}

/** Turn URL params into a valid filter. Bad values are dropped, never an error. */
export function parseGenreFilter(src: ParamSource): GenreFilter {
  const raw = get(src, "genres");
  if (!raw) return NO_GENRES;
  return normalizeGenres(
    raw.split(";").map((part) => {
      const [name = "", ...styles] = part.split("|");
      return { name, styles };
    }),
  );
}

export function isGenreActive(f: GenreFilter): boolean {
  return f.length > 0;
}

/** The `genres` param value (not URL-encoded), e.g. "Jazz;Funk / Soul|Afrobeat". Empty when inactive. */
export function serializeGenres(f: GenreFilter): string {
  return normalizeGenres(f)
    .map((g) => [g.name, ...g.styles].join("|"))
    .join(";");
}

/** Argument for the filtered RPCs: `{ "Jazz": [], "Funk / Soul": ["Afrobeat"] }` (jsonb), or null for no filter. */
export function toGenreRpcArgs(f: GenreFilter) {
  return { p_genres: f.length ? Object.fromEntries(f.map((g) => [g.name, g.styles])) : null };
}

/** Short label, e.g. "Jazz, Funk / Soul (Afrobeat)". */
export function describeGenres(f: GenreFilter): string {
  if (!f.length) return "All genres";
  return f.map((g) => (g.styles.length ? `${g.name} (${g.styles.join(", ")})` : g.name)).join(", ");
}

/** Select a genre (whole genre), or deselect it along with its styles. */
export function toggleGenre(f: GenreFilter, name: string): GenreFilter {
  return f.some((g) => g.name === name)
    ? f.filter((g) => g.name !== name)
    : normalizeGenres([...f, { name, styles: [] }]);
}

/** Pick or unpick a style under an already-selected genre. Unpicking the last style leaves the whole genre. */
export function toggleStyle(f: GenreFilter, genre: string, style: string): GenreFilter {
  return normalizeGenres(
    f.map((g) => {
      if (g.name !== genre) return g;
      const styles = g.styles.includes(style) ? g.styles.filter((s) => s !== style) : [...g.styles, style];
      return { name: g.name, styles };
    }),
  );
}

// ───────────────────────── Options shown in the panel ─────────────────────────

/** A row from the collection_genres RPC. style null = the genre's total. */
export type GenreRow = { genre: string; style: string | null; record_count: number | string };
export type StyleOption = { name: string; count: number };
export type GenreOption = { name: string; count: number; styles: StyleOption[] };

const byCount = <T extends { name: string; count: number }>(a: T, b: T) => b.count - a.count || byName(a.name, b.name);

/** Group RPC rows into genres (largest first), each with its styles (largest first). */
export function groupGenreOptions(rows: readonly GenreRow[]): GenreOption[] {
  const genres = new Map<string, GenreOption>();
  const option = (name: string) => {
    let g = genres.get(name);
    if (!g) genres.set(name, (g = { name, count: 0, styles: [] }));
    return g;
  };
  for (const r of rows) {
    if (!isOfferable(r.genre)) continue;
    const count = Number(r.record_count);
    if (r.style === null) option(r.genre).count = count;
    else if (isOfferable(r.style)) option(r.genre).styles.push({ name: r.style, count });
  }
  return [...genres.values()]
    .map((g) => ({ ...g, styles: g.styles.sort(byCount) }))
    .sort(byCount);
}
