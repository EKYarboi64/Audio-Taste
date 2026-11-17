import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAllowedUser } from "@/lib/supabase/server";
import { Globe, type PlaceCount } from "@/components/Globe";

export default function Home() {
  return (
    <main className="relative flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <h1 className="font-semibold">Record Globe</h1>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/import" className="underline">Import</Link>
          <form action="/auth/signout" method="post">
            <button type="submit" className="underline">Sign out</button>
          </form>
        </nav>
      </header>
      <Suspense fallback={<p className="p-4 text-sm text-zinc-500">Loading your collection…</p>}>
        <CollectionGlobe />
      </Suspense>
    </main>
  );
}

async function CollectionGlobe() {
  const user = await getAllowedUser();
  if (!user) redirect("/login");

  const [{ data: counts, error }, { count: unplaced }] = await Promise.all([
    user.supabase.rpc("place_counts", { p_level: "country", p_user_id: user.id }),
    user.supabase.from("collection_items").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("place_id", null),
  ]);
  if (error) {
    return (
      <p role="alert" className="p-4 text-sm text-red-600">
        Couldn&apos;t load your collection: {error.message}
      </p>
    );
  }
  const rows = (counts ?? []) as PlaceCount[];
  const total = rows.reduce((n, r) => n + Number(r.record_count), 0) + (unplaced ?? 0);

  if (total === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
        <p>No records yet.</p>
        <Link href="/import" className="rounded-md bg-foreground px-4 py-2 text-background">Import from Discogs</Link>
      </div>
    );
  }

  const sorted = [...rows].sort((a, b) => b.record_count - a.record_count);
  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="min-h-[60vh] flex-1 md:min-h-0">
        <Globe counts={rows.map((r) => ({ ...r, record_count: Number(r.record_count) }))} />
      </div>
      {/* Keyboard / screen-reader friendly view of the same data. */}
      <aside className="max-h-[40vh] overflow-y-auto border-t border-zinc-200 p-4 text-sm md:max-h-none md:w-64 md:border-l md:border-t-0 dark:border-zinc-800">
        <p className="mb-2 font-medium">{total} records</p>
        {!!unplaced && <p className="mb-3 text-amber-700 dark:text-amber-400">{unplaced} unplaced</p>}
        <ul className="flex flex-col gap-1">
          {sorted.map((r) => (
            <li key={r.place_id} className="flex justify-between gap-2">
              <span>{r.name}</span>
              <span className="tabular-nums text-zinc-500">{r.record_count}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
