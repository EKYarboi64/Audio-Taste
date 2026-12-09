"use client";
import type { Ref } from "react";
import { MIN_YEAR, decadeOptions, normalizeRange, type YearBasis, type YearFilter } from "@/lib/filters/yearFilter";

/**
 * The Year section of the Filters panel: an original/pressing toggle, a 1900–now range slider and decade
 * chips. Controlled: it edits the panel's draft, which only takes effect on Apply. Selecting any decade
 * disables the slider (decades win).
 */
export function YearFields({
  value,
  onChange,
  maxYear,
  firstControlRef,
}: {
  value: YearFilter;
  onChange: (update: (prev: YearFilter) => YearFilter) => void;
  maxYear: number;
  firstControlRef?: Ref<HTMLButtonElement>;
}) {
  const usingDecades = !!value.decades?.length;
  const lo = value.from ?? MIN_YEAR;
  const hi = value.to ?? maxYear;
  const setRange = (from: number, to: number) => onChange((d) => ({ ...d, ...normalizeRange(from, to, maxYear) }));
  const toggleDecade = (decade: number) =>
    onChange((d) => {
      const set = new Set(d.decades ?? []);
      if (set.has(decade)) set.delete(decade);
      else set.add(decade);
      // from/to are kept, so clearing every decade brings the slider range back.
      return { ...d, decades: set.size ? [...set].sort((a, b) => a - b) : null };
    });
  const pct = (y: number) => ((y - MIN_YEAR) / (maxYear - MIN_YEAR)) * 100;

  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className="mb-1.5 font-medium">Year to filter on</legend>
        <div role="group" className="grid grid-cols-2 rounded-md border border-zinc-300 p-0.5 dark:border-zinc-700">
          {(
            [
              ["original", "Original release"],
              ["pressing", "Your pressing"],
            ] as [YearBasis, string][]
          ).map(([basis, label], i) => (
            <button
              key={basis}
              ref={i === 0 ? firstControlRef : undefined}
              type="button"
              aria-pressed={value.basis === basis}
              onClick={() => onChange((d) => ({ ...d, basis }))}
              className={`rounded px-2 py-1 ${
                value.basis === basis ? "bg-emerald-700 text-white" : "hover:bg-zinc-100 dark:hover:bg-zinc-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={usingDecades} className={usingDecades ? "opacity-50" : undefined}>
        <legend className="mb-1.5 flex w-full justify-between font-medium">
          <span>Year range</span>
          <span className="font-normal tabular-nums text-zinc-500">{usingDecades ? "Using decades" : `${lo} – ${hi}`}</span>
        </legend>
        <div className="dual-range relative h-6">
          <div aria-hidden className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div
            aria-hidden
            className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-emerald-600"
            style={{ left: `${pct(lo)}%`, right: `${100 - pct(hi)}%` }}
          />
          <input
            type="range"
            min={MIN_YEAR}
            max={maxYear}
            value={lo}
            aria-label="From year"
            onChange={(e) => setRange(Math.min(Number(e.target.value), hi), hi)}
            // When both thumbs meet, keep the one that can still move on top.
            style={{ zIndex: lo > (MIN_YEAR + maxYear) / 2 ? 2 : 1 }}
          />
          <input
            type="range"
            min={MIN_YEAR}
            max={maxYear}
            value={hi}
            aria-label="To year"
            onChange={(e) => setRange(lo, Math.max(Number(e.target.value), lo))}
          />
        </div>
        <div aria-hidden className="mt-1 flex justify-between text-xs text-zinc-500">
          <span>{MIN_YEAR}</span>
          <span>{maxYear}</span>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1.5 font-medium">
          Decades <span className="font-normal text-zinc-500">(pick any)</span>
        </legend>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
          {decadeOptions(maxYear).map((d) => {
            const on = !!value.decades?.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => toggleDecade(d)}
                className={`rounded-md border px-1 py-1 tabular-nums ${
                  on
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
                }`}
              >
                {d}s
              </button>
            );
          })}
        </div>
      </fieldset>

      <p className="text-xs text-zinc-500">Records with no known year are hidden while a year filter is on.</p>
    </div>
  );
}
