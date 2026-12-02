import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicOrigin, supabaseEnv } from "./env";

const PROTECTED = ["/app", "/admin", "/mfa"];
const AUTH_ONLY_GUEST = ["/login", "/register"];

export const isProtected = (path: string) => PROTECTED.some((p) => path === p || path.startsWith(p + "/"));

/**
 * Refreshes the Supabase session cookie on every request and gates protected routes.
 * Roles / account status are checked again in the server layouts (database is the source of truth).
 */
export async function updateSession(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const env = supabaseEnv();
  // Server components can't see the URL; forward it (used to return to the right admin page after MFA).
  const forward = () => {
    const h = new Headers(request.headers);
    h.set("x-apex-path", path + request.nextUrl.search);
    return NextResponse.next({ request: { headers: h } });
  };
  let response = forward();

  if (!env) {
    if (isProtected(path)) return redirectTo(request, "/login", { error: "not_configured" });
    return response;
  }

  // No Supabase auth cookie → a visitor who is not logged in: skip the Auth round trip (faster public pages).
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (!hasSession) {
    if (isProtected(path)) return redirectTo(request, "/login", { next: path + request.nextUrl.search }, response);
    return response;
  }

  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = forward();
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getUser() validates the token with the Auth server (do not trust the cookie alone).
  const { data: { user } } = await supabase.auth.getUser();

  if (!user && isProtected(path)) {
    return redirectTo(request, "/login", { next: path + request.nextUrl.search }, response);
  }
  if (user && AUTH_ONLY_GUEST.includes(path)) {
    return redirectTo(request, "/app/dashboard", {}, response);
  }
  if (isProtected(path) || path === "/reset-password") {
    // Private pages must never be served from cache (e.g. browser back button after logout).
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }
  return response;
}

function redirectTo(request: NextRequest, pathname: string, params: Record<string, string>, carry?: NextResponse) {
  const url = new URL(pathname, publicOrigin(request.nextUrl.origin));
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url);
  carry?.cookies.getAll().forEach((c) => res.cookies.set(c));
  return res;
}
