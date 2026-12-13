"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { passcodeConfig, passcodeMatches } from "@/lib/auth/passcode";
import { isAllowedEmail, serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };

const Email = z.email();

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = Email.safeParse(String(formData.get("email") ?? "").trim());
  if (!parsed.success) return { status: "error", message: "Enter a valid email address." };

  // Same reply whether or not the address is allowed, so the form can't be used to probe for it.
  const sent: LoginState = { status: "sent", message: "If that address is allowed, a sign-in link is on its way." };
  if (!isAllowedEmail(parsed.data)) return sent;

  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { emailRedirectTo: `${origin}/auth/confirm`, shouldCreateUser: true },
  });
  if (error) return { status: "error", message: "Couldn't send the link. Try again in a minute." };
  return sent;
}

/**
 * TEMPORARY: sign in as ALLOWED_EMAIL with the shared PASSCODE (see src/lib/auth/passcode.ts).
 * Mints a real Supabase session (admin-generated magic-link token, verified here) so the proxy
 * and RLS treat it exactly like an emailed-link sign-in. No email is sent.
 */
export async function signInWithPasscode(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const config = passcodeConfig();
  if (!config) return { status: "error", message: "Passcode sign-in is off." };

  if (!passcodeMatches(String(formData.get("passcode") ?? ""), config.passcode)) {
    await new Promise((r) => setTimeout(r, 1000)); // slow down guessing
    return { status: "error", message: "That passcode didn't work." };
  }

  const failed: LoginState = { status: "error", message: "Couldn't sign you in. Try again in a minute." };
  const { data, error } = await createAdminClient().auth.admin.generateLink({
    type: "magiclink",
    email: serverEnv().ALLOWED_EMAIL,
  });
  if (error) return failed;

  const supabase = await createClient();
  const verified = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: data.properties.hashed_token });
  if (verified.error) return failed;

  redirect("/");
}
