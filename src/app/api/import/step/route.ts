import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAllowedUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runStep } from "@/lib/import/job";

// Each step does ~40 s of lookups; the import page calls it in a loop until the job is done.
export const maxDuration = 60;

const Body = z.object({ jobId: z.number().int().positive() });

export async function POST(request: NextRequest) {
  const user = await getAllowedUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "jobId required" }, { status: 400 });

  try {
    // Admin client because shared cache tables are server-written; runStep scopes everything to user.id.
    return NextResponse.json(await runStep(createAdminClient(), user.id, parsed.data.jobId));
  } catch (e) {
    // Leave the job running: the next step resumes where this one stopped.
    console.error("import step failed", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Import step failed" }, { status: 502 });
  }
}
