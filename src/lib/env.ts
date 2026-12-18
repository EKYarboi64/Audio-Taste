import "server-only";
import { z } from "zod";

const ServerEnv = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  ALLOWED_EMAIL: z.email(),
  DISCOGS_USERNAME: z.string().min(1),
  DISCOGS_TOKEN: z.string().min(1),
  DISCOGS_USER_AGENT: z.string().min(1),
  MUSICBRAINZ_USER_AGENT: z.string().min(1),
  // Optional: without them, Spotify matching is skipped and previews show "not matched yet".
  SPOTIFY_CLIENT_ID: z.string().optional().transform((v) => v?.trim() || undefined),
  SPOTIFY_CLIENT_SECRET: z.string().optional().transform((v) => v?.trim() || undefined),
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | undefined;

/** Server-only settings. Throws with the names of any missing values. */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = ServerEnv.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Missing or invalid environment variables: ${missing}. See .env.example.`);
  }
  cached = parsed.data;
  return cached;
}

export function isAllowedEmail(email: string | null | undefined): boolean {
  const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  return !!allowed && !!email && email.trim().toLowerCase() === allowed;
}
