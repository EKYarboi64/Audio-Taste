"use client";
import { useState } from "react";
import { toggleGenre, toggleStyle, type GenreFilter, type GenreOption } from "@/lib/filters/genreFilter";

const STYLES_SHOWN = 12;

/**
 * The Genre section of the Filters panel. The collection's genres are buttons (largest first). Selecting one
 * reveals its styles as sub-filters; with none picked the whole genre counts. Controlled, like YearFields.
 */
export function GenreFields({
  value,
  onChange,
  options,
}: {
  value: GenreFilter;
  onChange: (update: (prev: GenreFilter) => GenreFilter) => void;
  options: GenreOption[];
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  // A genre in the URL that the collection no longer has still gets a button, so it can be turned off.
  const known = new Set(options.map((o) => o.name));
  const all: GenreOption[] = [
    ...options,
    ...value
      .filter((g) => !known.has(g.name))
      .map((g) => ({ name: g.name, count: 0, styles: g.styles.map((s) => ({ name: s, count: 0 })) })),
  ];
  const selected = new Map(value.map((g) => [g.name, g.styles]));

  if (!all.length) return <p className="text-zinc-500">No genres in your collection yet.</p>;

  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className="mb-1.5 font-medium">
          Genres <span className="font-normal text-zinc-500">(pick any)</span>
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {all.map((g) => {
            const on = selected.has(g.name);
            return (
              <button
                key={g.name}
                type="button"
                aria-pressed={on}
                onClick={() => onChange((f) => toggleGenre(f, g.name))}
                className={`flex items-baseline gap-1.5 rounded-md border px-2 py-1 ${
                  on
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
                }`}
              >
                <span>{g.name}</span>
                <span className={`text-xs tabular-nums ${on ? "text-emerald-100" : "text-zinc-500"}`}>{g.count}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {all
        .filter((g) => selected.has(g.name))
        .map((g) => {
          const picked = selected.get(g.name) ?? [];
          const open = expanded.has(g.name);
          // Picked styles always stay visible, even past the cut-off.
          const shown = open ? g.styles : g.styles.filter((s, i) => i < STYLES_SHOWN || picked.includes(s.name));
          return (
            <fieldset key={g.name} className="border-l-2 border-emerald-700 pl-3">
              <legend className="mb-1.5 flex w-full justify-between gap-2 font-medium">
                <span>{g.name} styles</span>
                <span className="font-normal text-zinc-500">
                  {picked.length ? `${picked.length} picked` : `All ${g.name}`}
                </span>
              </legend>
              {g.styles.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {shown.map((s) => {
                    const on = picked.includes(s.name);
                    return (
                      <button
                        key={s.name}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange((f) => toggleStyle(f, g.name, s.name))}
                        className={`flex items-baseline gap-1 rounded-full border px-2 py-0.5 text-xs ${
                          on
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
                        }`}
                      >
                        <span>{s.name}</span>
                        {s.count > 0 && (
                          <span className={`tabular-nums ${on ? "text-emerald-100" : "text-zinc-500"}`}>{s.count}</span>
                        )}
                      </button>
                    );
                  })}
                  {g.styles.length > STYLES_SHOWN && (
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        setExpanded((prev) => {
                          const next = new Set(prev);
                          if (open) next.delete(g.name);
                          else next.add(g.name);
                          return next;
                        })
                      }
                      className="px-1 text-xs text-zinc-600 underline underline-offset-2 dark:text-zinc-400"
                    >
                      {open ? "Show fewer" : `Show all ${g.styles.length}`}
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">No styles listed on these records.</p>
              )}
            </fieldset>
          );
        })}

      <p className="text-xs text-zinc-500">
        Records with no genre are hidden while a genre filter is on. Picking styles narrows just that genre.
      </p>
    </div>
  );
}
