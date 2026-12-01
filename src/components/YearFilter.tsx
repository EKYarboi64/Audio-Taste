"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  MIN_YEAR,
  NO_FILTER,
  decadeOptions,
  describe,
  isActive,
  normalizeRange,
  toQueryString,
  type YearBasis,
  type YearFilter as Filter,
} from "@/lib/filters/yearFilter";

/**
 * Filter button over the globe, opening a panel with an original/pressing toggle, a 1900–now range slider
 * and decade chips. Nothing changes until Apply, which puts the filter in the URL; the server page then
 * re-renders with filtered counts. Selecting any decade disables the slider (decades win).
 */
export function YearFilter({ filter, maxYear }: { filter: Filter; maxYear: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Filter>(filter);
  const [pending, startTransition] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstControl = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const active = isActive(filter);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  const toggle = () => {
    if (open) return close(false);
    setDraft(filter); // each opening starts from what's applied
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    firstControl.current?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const apply = () => {
    const decades = draft.decades?.length ? draft.decades : null;
    const next: Filter = decades
      ? { basis: draft.basis, from: null, to: null, decades }
      : { basis: draft.basis, ...normalizeRange(draft.from, draft.to, maxYear), decades: null };
    const qs = toQueryString(next);
    close(true);
    startTransition(() => router.push(qs ? `/?${qs}` : "/", { scroll: false }));
  };

  const usingDecades = !!draft.decades?.length;
  const lo = draft.from ?? MIN_YEAR;
  const hi = draft.to ?? maxYear;
  const setRange = (from: number, to: number) => setDraft((d) => ({ ...d, ...normalizeRange(from, to, maxYear) }));
  const toggleDecade = (decade: number) =>
    setDraft((d) => {
      const set = new Set(d.decades ?? []);
      if (set.has(decade)) set.delete(decade);
      else set.add(decade);
      // from/to are kept, so clearing every decade brings the slider range back.
      return { ...d, decades: set.size ? [...set].sort((a, b) => a - b) : null };
    });
  const pct = (y: number) => ((y - MIN_YEAR) / (maxYear - MIN_YEAR)) * 100;

  return (
    <div ref={root} className="absolute left-3 top-3 z-10 text-sm">
      <button
        ref={trigger}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={active ? `Year filter: ${describe(filter)}` : "Filter by year"}
        className={`flex items-center gap-2 rounded-md border px-3 py-1.5 shadow-sm ${
          active
            ? "border-emerald-700 bg-emerald-700 text-white"
            : "border-zinc-300 bg-background hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
        }`}
      >
        <FunnelIcon />
        <span>{pending ? "Filtering…" : active ? describe(filter) : "Year"}</span>
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Filter by year"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close(true);
            }
          }}
          className="mt-2 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-4 rounded-lg border border-zinc-200 bg-background p-4 shadow-lg dark:border-zinc-800"
        >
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
                  ref={i === 0 ? firstControl : undefined}
                  type="button"
                  aria-pressed={draft.basis === basis}
                  onClick={() => setDraft((d) => ({ ...d, basis }))}
                  className={`rounded px-2 py-1 ${
                    draft.basis === basis ? "bg-emerald-700 text-white" : "hover:bg-zinc-100 dark:hover:bg-zinc-900"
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
              <span className="font-normal tabular-nums text-zinc-500">
                {usingDecades ? "Using decades" : `${lo} – ${hi}`}
              </span>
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
                const on = !!draft.decades?.includes(d);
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

          <p className="text-xs text-zinc-500">Records with no known year are hidden while a filter is on.</p>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDraft(NO_FILTER)}
              className="rounded-md px-3 py-1.5 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
            >
              Reset
            </button>
            <button type="button" onClick={apply} className="rounded-md bg-foreground px-4 py-1.5 text-background">
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function FunnelIcon() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="size-4">
      <path d="M3 4a1 1 0 0 1 1-1h12a1 1 0 0 1 .8 1.6L12 10.67V16a1 1 0 0 1-1.45.9l-2-1A1 1 0 0 1 8 15v-4.33L3.2 4.6A1 1 0 0 1 3 4Z" />
    </svg>
  );
}
