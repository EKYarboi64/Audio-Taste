import { NextResponse } from "next/server";
import { getAllowedUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { latestJob, startImport } from "@/lib/import/job";

export const maxDuration = 60;

/** Latest import job for the signed-in user (read through RLS). */
export async function GET() {
  const user = await getAllowedUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json({ job: await latestJob(user.supabase, user.id) });
}

/** Starts an import (or returns the one already running). */
export async function POST() {
  const user = await getAllowedUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  try {
    const job = await startImport(createAdminClient(), user.id);
    return NextResponse.json({ job });
  } catch (e) {
    console.error("import start failed", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Import failed to start" }, { status: 502 });
  }
}
