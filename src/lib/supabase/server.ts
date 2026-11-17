import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { connection } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAllowedEmail, serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/** Supabase client acting as the signed-in user (Row Level Security applies). Create one per request. */
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component, where cookies are read-only. The proxy refreshes sessions.
          }
        },
      },
    },
  );
}

/**
 * Local-only login bypass: DEV_SKIP_AUTH=true in .env.local, honoured only by `next dev`.
 * Production builds always require a real sign-in.
 */
export function authSkipped() {
  return process.env.NODE_ENV === "development" && process.env.DEV_SKIP_AUTH === "true";
}

let devUserId: string | undefined;

/** With the bypass on, act as the ALLOWED_EMAIL user (created on first use) via the admin client. */
async function devUser(): Promise<{ id: string; email: string; supabase: SupabaseClient }> {
  await connection(); // per-request, never prerendered
  const email = serverEnv().ALLOWED_EMAIL;
  const supabase = createAdminClient();
  if (!devUserId) {
    const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw new Error(error.message);
    devUserId = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
    if (!devUserId) {
      const created = await supabase.auth.admin.createUser({ email, email_confirm: true });
      if (created.error) throw new Error(created.error.message);
      devUserId = created.data.user.id;
    }
  }
  return { id: devUserId, email, supabase };
}

/**
 * The signed-in, allow-listed user, or null. Verifies the JWT rather than trusting the cookie.
 * `supabase` is RLS-scoped normally, but the admin client under the dev bypass, so callers
 * must still filter per-user queries by `id`.
 */
export async function getAllowedUser(): Promise<{ id: string; email: string; supabase: SupabaseClient } | null> {
  if (authSkipped()) return devUser();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return null;
  const { sub, email } = data.claims as { sub: string; email?: string };
  if (!isAllowedEmail(email)) return null;
  return { id: sub, email: email!, supabase };
}
