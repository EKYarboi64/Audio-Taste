"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ImportJob, StepResult } from "@/lib/import/job";

const PHASE_LABEL: Record<StepResult["phase"], string> = {
  masters: "Fetching album years from Discogs",
  artists: "Looking up where each artist is from (MusicBrainz)",
  fallback: "Checking first-release countries for the rest",
  placing: "Placing records on the globe",
  spotify: "Finding each album on Spotify for previews",
  done: "Done",
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ImportRunner() {
  const [job, setJob] = useState<ImportJob | null>(null);
  const [step, setStep] = useState<StepResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const stopped = useRef(false);

  const loop = useCallback(async (jobId: number) => {
    setRunning(true);
    setError(null);
    let failures = 0;
    while (!stopped.current) {
      const res = await fetch("/api/import/step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      }).catch(() => null);
      if (!res?.ok) {
        const body = await res?.json().catch(() => null);
        failures++;
        // Rate limits and API hiccups are expected over a long import: back off, then carry on.
        if (failures >= 5) {
          setError(`${body?.error ?? "The import stopped responding."} Progress is saved; reopen this page to resume.`);
          break;
        }
        await wait(10_000 * failures);
        continue;
      }
      failures = 0;
      const result = (await res.json()) as StepResult;
      setStep(result);
      setJob(result.job);
      if (result.job.status !== "running") break;
    }
    setRunning(false);
  }, []);

  useEffect(() => {
    stopped.current = false;
    (async () => {
      const res = await fetch("/api/import");
      if (!res.ok) return setError("Couldn't load import status.");
      const { job } = (await res.json()) as { job: ImportJob | null };
      setJob(job);
      if (job?.status === "running") loop(job.id); // resume after the tab was closed
    })();
    return () => {
      stopped.current = true;
    };
  }, [loop]);

  async function start() {
    setError(null);
    setRunning(true);
    const res = await fetch("/api/import", { method: "POST" });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setRunning(false);
      return setError(body?.error ?? "Couldn't start the import.");
    }
    setJob(body.job);
    loop(body.job.id);
  }

  const remaining = step
    ? step.remaining.masters + step.remaining.artists + step.remaining.fallback + (step.remaining.spotify ?? 0)
    : null;
  const doneCount = job?.lookups_done ?? 0;
  const pct =
    job?.status === "done" ? 100 : remaining != null ? Math.round((doneCount / Math.max(1, doneCount + remaining)) * 100) : 0;

  return (
    <div className="flex flex-col gap-4">
      {job && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {job.total} records in your Discogs collection · {job.lookups_done} lookups done
            {job.lookups_failed > 0 && ` · ${job.lookups_failed} failed`}
          </p>
          <div
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Import progress"
            className="h-2 w-full overflow-hidden rounded bg-zinc-200 dark:bg-zinc-800"
          >
            <div className="h-full bg-emerald-600 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p aria-live="polite" className="text-sm">
            {job.status === "running" ? (step ? PHASE_LABEL[step.phase] : "Starting…") : job.status === "done" ? "Import finished." : `Import failed: ${job.error}`}
            {step && job.status === "running" && remaining != null && ` (${remaining} left)`}
          </p>
        </div>
      )}

      {step?.placed && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-zinc-500">Artist origin</dt><dd className="text-lg font-semibold">{step.placed.system}</dd></div>
          <div><dt className="text-zinc-500">First-release country</dt><dd className="text-lg font-semibold">{step.placed.discogs}</dd></div>
          <div><dt className="text-zinc-500">Placed by you</dt><dd className="text-lg font-semibold">{step.placed.manual}</dd></div>
          <div><dt className="text-zinc-500">Unplaced</dt><dd className="text-lg font-semibold">{step.placed.unplaced}</dd></div>
        </dl>
      )}

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={start}
          disabled={running}
          className="rounded-md bg-foreground px-4 py-2 font-medium text-background disabled:opacity-60"
        >
          {running ? "Importing…" : job ? "Re-import from Discogs" : "Import from Discogs"}
        </button>
        {job?.status === "done" && (
          <Link href="/" className="rounded-md border border-zinc-300 px-4 py-2 dark:border-zinc-700">
            View the globe
          </Link>
        )}
      </div>
      <p className="text-xs text-zinc-500">
        A first import of ~300 records takes several minutes because Discogs and MusicBrainz limit request rates.
        You can leave this page; reopening it resumes where it stopped. Re-imports only fetch new records.
      </p>
    </div>
  );
}
