import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  getSupabaseAuthCookieName,
  isInvalidRefreshTokenError,
} from "@/lib/supabase/session";

// Public pages that must still load with a dead session: the callback completes email links.
const noSessionRedirectPaths = new Set(["/auth/callback", "/request-access"]);

const pkceVerifierCookie = /-code-verifier(\.\d+)?$/;

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        // A failed refresh also makes the library delete PKCE verifiers. They belong to a pending
        // email link, not the dead session, and /auth/callback needs them to exchange its code.
        const updates = cookiesToSet.filter(({ name, value }) => value !== "" || !pkceVerifierCookie.test(name));
        updates.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        updates.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { error } = await supabase.auth.getUser();
  if (isInvalidRefreshTokenError(error)) {
    const accept = request.headers.get("accept") ?? "";
    const isDocumentNavigation =
      request.method === "GET" &&
      accept.includes("text/html") &&
      !request.nextUrl.pathname.startsWith("/api/") &&
      !noSessionRedirectPaths.has(request.nextUrl.pathname);
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/";
    loginUrl.search = "";
    loginUrl.searchParams.set("authError", "session");
    const authResponse = isDocumentNavigation
      ? NextResponse.redirect(loginUrl)
      : response;
    const authCookieName = getSupabaseAuthCookieName(url);
    for (const { name } of request.cookies.getAll()) {
      if (name === authCookieName || name.startsWith(`${authCookieName}.`)) {
        authResponse.cookies.set(name, "", { maxAge: 0, path: "/" });
      }
    }
    return authResponse;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
