import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { SpotifyClient } from "./client";

// Module scope so the token and request spacing carry over between requests on a warm instance.
let client: SpotifyClient | undefined;

/** The shared Spotify client, or null when the credentials aren't set (matching is then skipped). */
export function spotifyClient(): SpotifyClient | null {
  const env = serverEnv();
  if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) return null;
  client ??= new SpotifyClient({ clientId: env.SPOTIFY_CLIENT_ID, clientSecret: env.SPOTIFY_CLIENT_SECRET });
  return client;
}

export type SpotifyStatus = "found" | "not_found" | "manual";

/**
 * Records a match result. Insert-only: an existing row (including a 'manual' one) is never overwritten.
 * Needs the service-role client, since only the server writes shared cache tables.
 */
export async function saveMatch(db: SupabaseClient, releaseId: number, albumId: string | null): Promise<void> {
  const { error } = await db.from("release_spotify").upsert(
    { discogs_release_id: releaseId, spotify_album_id: albumId, status: albumId ? "found" : "not_found" },
    { onConflict: "discogs_release_id", ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
}
