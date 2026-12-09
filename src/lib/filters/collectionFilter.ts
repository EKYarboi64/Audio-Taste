import type { ParamSource } from "./params";
import {
  NO_FILTER as NO_YEAR_FILTER,
  describe as describeYears,
  isActive as isYearActive,
  parseYearFilter,
  toQueryString as yearQueryString,
  toRpcArgs as yearRpcArgs,
  type YearFilter,
} from "./yearFilter";
import { describeGenres, isGenreActive, parseGenreFilter, serializeGenres, toGenreRpcArgs, type GenreFilter } from "./genreFilter";

/**
 * Every filter on the globe, together. The home page, /api/records and the Filters panel all go through
 * this module, so applying one filter never drops another from the URL. Filters combine with AND.
 */
export type CollectionFilter = { year: YearFilter; genre: GenreFilter };

export const NO_FILTERS: CollectionFilter = { year: NO_YEAR_FILTER, genre: [] };

export function parseCollectionFilter(src: ParamSource, maxYear?: number): CollectionFilter {
  return { year: parseYearFilter(src, maxYear), genre: parseGenreFilter(src) };
}

export function isActive(f: CollectionFilter): boolean {
  return isYearActive(f.year) || isGenreActive(f.genre);
}

/** Query string for all filters, without a leading '?'. Empty when nothing is filtered. */
export function toQueryString(f: CollectionFilter): string {
  const parts = [yearQueryString(f.year)];
  const genres = serializeGenres(f.genre);
  if (genres) parts.push(readable(new URLSearchParams({ genres }).toString()));
  return parts.filter(Boolean).join("&");
}

/** Arguments for the place_counts / place_records / collection_summary RPCs. */
export function toRpcArgs(f: CollectionFilter) {
  return { ...yearRpcArgs(f.year), ...toGenreRpcArgs(f.genre) };
}

/** Short label for the active filters, e.g. "1970s · original year · Jazz". */
export function describe(f: CollectionFilter): string {
  const parts: string[] = [];
  if (isYearActive(f.year)) parts.push(describeYears(f.year));
  if (isGenreActive(f.genre)) parts.push(describeGenres(f.genre));
  return parts.join(" · ") || "Everything";
}

/** Keep the list separators and slashes readable in the address bar. `&` inside a name stays encoded. */
function readable(qs: string): string {
  return qs.replace(/%3B/gi, ";").replace(/%7C/gi, "|").replace(/%2F/gi, "/").replace(/%2C/gi, ",");
}
