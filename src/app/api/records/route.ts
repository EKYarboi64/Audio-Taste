import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAllowedUser } from "@/lib/supabase/server";
import { parseCollectionFilter, toRpcArgs } from "@/lib/filters/collectionFilter";

export type PlaceRecord = {
  item_id: number;
  release_id: number;
  title: string;
  artists_display: string;
  thumb_url: string | null;
  /** The year the filter used (original or pressing, per the filter's basis). null = unknown. */
  year: number | null;
  /** Spotify album for the preview embed; null unless spotify_status is 'found' or 'manual'. */
  spotify_album_id: string | null;
  /** null = not matched yet (the panel asks /api/releases/[id]/spotify on click). */
  spotify_status: "found" | "not_found" | "manual" | null;
};

const PlaceId = z.string().trim().min(1).max(64);

/**
 * The signed-in user's records at one globe place (country rollup, matching place_counts).
 * Accepts the same filter params as the home page (see lib/filters/collectionFilter).
 */
export async function GET(request: NextRequest) {
  const user = await getAllowedUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const place = PlaceId.safeParse(request.nextUrl.searchParams.get("place"));
  if (!place.success) return NextResponse.json({ error: "Missing or invalid place" }, { status: 400 });

  const { data, error } = await user.supabase.rpc("place_records", {
    p_place_id: place.data,
    p_level: "country",
    p_user_id: user.id,
    ...toRpcArgs(parseCollectionFilter(request.nextUrl.searchParams)),
  });
  if (error) {
    console.error("place_records failed", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ records: (data ?? []) as PlaceRecord[] });
}
