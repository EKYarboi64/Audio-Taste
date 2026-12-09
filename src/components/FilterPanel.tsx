"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NO_FILTERS, describe, isActive, toQueryString, type CollectionFilter } from "@/lib/filters/collectionFilter";
import { normalizeGenres, type GenreOption } from "@/lib/filters/genreFilter";
import { normalizeYearFilter } from "@/lib/filters/yearFilter";
import { YearFields } from "@/components/YearFields";
import { GenreFields } from "@/components/GenreFields";

/**
 * Filters button over the globe, opening one panel with a Year section and a Genre section. Nothing changes
 * until Apply, which puts every filter in the URL; the server page then re-renders with filtered counts.
 */
export function FilterPanel({
  filter,
  maxYear,
  genreOptions,
}: {
  filter: CollectionFilter;
  maxYear: number;
  genreOptions: GenreOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CollectionFilter>(filter);
  const [pending, startTransition] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstControl = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const active = isActive(filter);
  const summary = describe(filter);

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
    const qs = toQueryString({ year: normalizeYearFilter(draft.year, maxYear), genre: normalizeGenres(draft.genre) });
    close(true);
    startTransition(() => router.push(qs ? `/?${qs}` : "/", { scroll: false }));
  };

  return (
    <div ref={root} className="absolute left-3 top-3 z-10 text-sm">
      <button
        ref={trigger}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={active ? `Filters: ${summary}` : "Filters"}
        title={active ? summary : undefined}
        className={`flex max-w-[min(22rem,calc(100vw-5rem))] items-center gap-2 rounded-md border px-3 py-1.5 shadow-sm ${
          active
            ? "border-emerald-700 bg-emerald-700 text-white"
            : "border-zinc-300 bg-background hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
        }`}
      >
        <FunnelIcon />
        <span className="truncate">{pending ? "Filtering…" : active ? summary : "Filters"}</span>
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Filters"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close(true);
            }
          }}
          className="mt-2 flex max-h-[calc(100dvh-7rem)] w-[min(24rem,calc(100vw-1.5rem))] flex-col rounded-lg border border-zinc-200 bg-background shadow-lg dark:border-zinc-800"
        >
          <div className="flex min-h-0 flex-col gap-5 overflow-y-auto p-4">
            <section aria-labelledby={`${panelId}-year`} className="flex flex-col gap-3">
              <h2 id={`${panelId}-year`} className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Year
              </h2>
              <YearFields
                value={draft.year}
                onChange={(update) => setDraft((d) => ({ ...d, year: update(d.year) }))}
                maxYear={maxYear}
                firstControlRef={firstControl}
              />
            </section>
            <section
              aria-labelledby={`${panelId}-genre`}
              className="flex flex-col gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800"
            >
              <h2 id={`${panelId}-genre`} className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Genre
              </h2>
              <GenreFields
                value={draft.genre}
                onChange={(update) => setDraft((d) => ({ ...d, genre: update(d.genre) }))}
                options={genreOptions}
              />
            </section>
          </div>

          <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setDraft(NO_FILTERS)}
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
    <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="size-4 shrink-0">
      <path d="M3 4a1 1 0 0 1 1-1h12a1 1 0 0 1 .8 1.6L12 10.67V16a1 1 0 0 1-1.45.9l-2-1A1 1 0 0 1 8 15v-4.33L3.2 4.6A1 1 0 0 1 3 4Z" />
    </svg>
  );
}
