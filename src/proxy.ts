import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Paths reachable without signing in.
const PUBLIC_PATHS = ["/login", "/auth/"];

/** Refreshes the Supabase session cookie and sends signed-out (or non-allow-listed) visitors to /login. */
export async function proxy(request: NextRequest) {
  // Local-only login bypass (see authSkipped in src/lib/supabase/server.ts).
  if (process.env.NODE_ENV === "development" && process.env.DEV_SKIP_AUTH === "true") {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  // Must run before anything else so a refreshed token is written to the response.
  const { data } = await supabase.auth.getClaims();
  const email = (data?.claims as { email?: string } | undefined)?.email;
  const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  const signedIn = !!email && !!allowed && email.toLowerCase() === allowed;

  const { pathname } = request.nextUrl;
  if (!signedIn && !PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|geo/|vendor/|.*\.(?:svg|png|jpg|jpeg|gif|webp|geojson)$).*)"],
};
