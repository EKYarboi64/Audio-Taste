import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAllowedUser } from "@/lib/supabase/server";
import type { PlaceCount } from "@/components/Globe";
import { CollectionView } from "@/components/CollectionView";
import { currentYear } from "@/lib/filters/yearFilter";
import { parseCollectionFilter, toRpcArgs } from "@/lib/filters/collectionFilter";
import { groupGenreOptions, type GenreRow } from "@/lib/filters/genreFilter";

type Summary = {
  collection_total: number;
  matching_total: number;
  matching_unplaced: number;
  unknown_year_hidden: number;
  unknown_genre_hidden: number;
};

export default function Home({ searchParams }: PageProps<"/">) {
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
        <CollectionGlobe searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function CollectionGlobe({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const user = await getAllowedUser();
  if (!user) redirect("/login");

  // The filters live in the URL (see lib/filters/collectionFilter), so Apply is just a navigation.
  const filter = parseCollectionFilter(await searchParams);
  const filterArgs = toRpcArgs(filter);

  const [
    { data: counts, error },
    { data: summaryRows, error: summaryError },
    { data: genreRows, error: genreError },
  ] = await Promise.all([
    user.supabase.rpc("place_counts", { p_level: "country", p_user_id: user.id, ...filterArgs }),
    user.supabase.rpc("collection_summary", { p_user_id: user.id, ...filterArgs }),
    user.supabase.rpc("collection_genres", { p_user_id: user.id }),
  ]);
  const failure = error ?? summaryError ?? genreError;
  if (failure) {
    return (
      <p role="alert" className="p-4 text-sm text-red-600">
        Couldn&apos;t load your collection: {failure.message}
      </p>
    );
  }
  const rows = (counts ?? []) as PlaceCount[];
  const raw = ((summaryRows ?? []) as Summary[])[0];
  const summary = {
    collectionTotal: Number(raw?.collection_total ?? 0),
    total: Number(raw?.matching_total ?? 0),
    unplaced: Number(raw?.matching_unplaced ?? 0),
    hiddenUnknownYear: Number(raw?.unknown_year_hidden ?? 0),
    hiddenUnknownGenre: Number(raw?.unknown_genre_hidden ?? 0),
  };

  if (summary.collectionTotal === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
        <p>No records yet.</p>
        <Link href="/import" className="rounded-md bg-foreground px-4 py-2 text-background">Import from Discogs</Link>
      </div>
    );
  }

  return (
    <CollectionView
      counts={rows.map((r) => ({ ...r, record_count: Number(r.record_count) }))}
      total={summary.total}
      unplaced={summary.unplaced}
      hiddenUnknownYear={summary.hiddenUnknownYear}
      hiddenUnknownGenre={summary.hiddenUnknownGenre}
      filter={filter}
      genreOptions={groupGenreOptions((genreRows ?? []) as GenreRow[])}
      maxYear={currentYear()}
    />
  );
}
