/** Either a `URLSearchParams` or the page's `searchParams` object. */
export type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

/** A trimmed param value, or undefined when missing/blank. Repeated params take the first. */
export function get(src: ParamSource, key: string): string | undefined {
  const v = src instanceof URLSearchParams ? src.get(key) ?? undefined : src[key];
  const s = Array.isArray(v) ? v[0] : v;
  return s?.trim() ? s.trim() : undefined;
}
