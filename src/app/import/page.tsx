import type { Metadata } from "next";
import Link from "next/link";
import { ImportRunner } from "./ImportRunner";

export const metadata: Metadata = { title: "Import · Record Globe" };

export default function ImportPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Import your Discogs collection</h1>
        <Link href="/" className="text-sm underline">Globe</Link>
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Each record is placed where its artist is from, using MusicBrainz. If MusicBrainz doesn&apos;t know, the
        country of the album&apos;s first release on Discogs is used instead. Anything left goes to the Unplaced shelf.
      </p>
      <ImportRunner />
    </main>
  );
}
