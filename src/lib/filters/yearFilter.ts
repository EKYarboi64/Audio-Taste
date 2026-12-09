import { z } from "zod";
import { get, type ParamSource } from "./params";

/**
 * The globe's year filter (PRD F6). It lives in the home page URL, e.g. `/?basis=original&decades=1960,1990`
 * or `/?basis=pressing&from=1970&to=1989`, and the server page, /api/records and the filter panel all read
 * it through this module so they agree on what's valid.
 *
 * - `basis`: which year to filter on. 'original' = the album's first release year (falling back to the
 *   pressing year for releases with no master); 'pressing' = the year this copy was pressed.
 * - Either a set of decades (any combination) or a from/to range, never both: decades win.
 * - `from`/`to` are null when they sit at the slider's ends, so an untouched slider means "no filter".
 */
export const MIN_YEAR = 1900;

export type YearBasis = "original" | "pressing";
export type YearFilter = { basis: YearBasis; from: number | null; to: number | null; decades: number[] | null };

export const NO_FILTER: YearFilter = { basis: "original", from: null, to: null, decades: null };

const Basis = z.enum(["original", "pressing"]);
const Year = z.coerce.number().int();

export function currentYear(): number {
  return new Date().getFullYear();
}

function year(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const r = Year.safeParse(raw);
  return r.success ? r.data : null;
}

/** Turn URL params into a valid filter. Bad or out-of-range values are dropped, never an error. */
export function parseYearFilter(src: ParamSource, maxYear = currentYear()): YearFilter {
  const basis = Basis.catch("original").parse(get(src, "basis"));

  const decades = [...new Set((get(src, "decades") ?? "").split(",").map((d) => year(d)))]
    .filter((d): d is number => d !== null && d % 10 === 0 && d >= MIN_YEAR && d <= maxYear)
    .sort((a, b) => a - b);
  if (decades.length) return { basis, from: null, to: null, decades };

  return { basis, ...normalizeRange(year(get(src, "from")), year(get(src, "to")), maxYear), decades: null };
}

/** Clamp to [MIN_YEAR, maxYear], swap if reversed, and null out an end that sits at its bound. */
export function normalizeRange(from: number | null, to: number | null, maxYear = currentYear()) {
  let lo = Math.min(Math.max(from ?? MIN_YEAR, MIN_YEAR), maxYear);
  let hi = Math.min(Math.max(to ?? maxYear, MIN_YEAR), maxYear);
  if (lo > hi) [lo, hi] = [hi, lo];
  return { from: lo > MIN_YEAR ? lo : null, to: hi < maxYear ? hi : null };
}

/** Settle a draft from the panel: decades win over the range, and the range is clamped and normalized. */
export function normalizeYearFilter(f: YearFilter, maxYear = currentYear()): YearFilter {
  const decades = f.decades?.length ? f.decades : null;
  return decades
    ? { basis: f.basis, from: null, to: null, decades }
    : { basis: f.basis, ...normalizeRange(f.from, f.to, maxYear), decades: null };
}

export function isActive(f: YearFilter): boolean {
  return !!f.decades?.length || f.from !== null || f.to !== null;
}

/** Query string for the filter, without a leading '?'. Empty when the filter does nothing. */
export function toQueryString(f: YearFilter): string {
  if (!isActive(f)) return "";
  const p = new URLSearchParams({ basis: f.basis });
  if (f.decades?.length) {
    p.set("decades", f.decades.join(","));
  } else {
    if (f.from !== null) p.set("from", String(f.from));
    if (f.to !== null) p.set("to", String(f.to));
  }
  // Keep commas readable in the address bar.
  return p.toString().replace(/%2C/g, ",");
}

/** Arguments for the place_counts / place_records / collection_summary RPCs. */
export function toRpcArgs(f: YearFilter) {
  const active = isActive(f);
  return {
    p_year_basis: f.basis,
    p_year_from: active ? f.from : null,
    p_year_to: active ? f.to : null,
    p_decades: f.decades?.length ? f.decades : null,
  };
}

/** Short label for an active filter, e.g. "1960s, 1990s · original year". */
export function describe(f: YearFilter): string {
  if (!isActive(f)) return "All years";
  let when: string;
  if (f.decades?.length) when = f.decades.map((d) => `${d}s`).join(", ");
  else if (f.from !== null && f.to !== null) when = f.from === f.to ? String(f.from) : `${f.from}–${f.to}`;
  else if (f.from !== null) when = `${f.from} onwards`;
  else when = `Up to ${f.to}`;
  return `${when} · ${f.basis} year`;
}

/** Decade starts from 1900 up to the current decade. */
export function decadeOptions(maxYear = currentYear()): number[] {
  const out: number[] = [];
  for (let d = MIN_YEAR; d <= maxYear; d += 10) out.push(d);
  return out;
}
