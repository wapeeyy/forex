import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnv } from "@/lib/supabase/env";

export type Role = "owner" | "admin" | "customer";
export type AccountStatus = "PENDING_VERIFICATION" | "ACTIVE" | "SUSPENDED" | "DISABLED";

export interface Profile {
  id: string;
  full_name: string;
  display_name: string | null;
  avatar_url: string | null;
  phone_number: string | null;
  country: string | null;
  timezone: string;
  account_status: AccountStatus;
  email_verified_at: string | null;
  created_at: string;
}

export interface SessionContext {
  userId: string;
  email: string;
  profile: Profile;
  roles: Role[];
  isAdmin: boolean;
  isOwner: boolean;
  /** "aal2" = password + verified TOTP in this session. Admin pages require it (as do the API and database). */
  aal: "aal1" | "aal2";
}

/** Verified session + profile + roles, read from the database (never from the browser). Cached per request. */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  if (!supabaseEnv()) return null;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const [{ data: profile }, { data: roles }, { data: aal }] = await Promise.all([
    supabase.from("profiles").select("id,full_name,display_name,avatar_url,phone_number,country,timezone,account_status,email_verified_at,created_at").eq("id", user.id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!profile) return null;
  const r = (roles ?? []).map((x) => x.role as Role);
  return {
    userId: user.id,
    email: user.email ?? "",
    profile: profile as Profile,
    roles: r,
    isAdmin: r.includes("admin") || r.includes("owner"),
    isOwner: r.includes("owner"),
    aal: aal?.currentLevel === "aal2" ? "aal2" : "aal1",
  };
});

/** Use in protected layouts/pages. Redirects instead of rendering private data. */
export async function requireUser(next = "/app/dashboard"): Promise<SessionContext> {
  const ctx = await getSessionContext();
  if (!ctx) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (ctx.profile.account_status === "DISABLED") redirect("/auth/signout?reason=disabled");
  if (ctx.profile.account_status === "PENDING_VERIFICATION") redirect("/verify-email");
  return ctx;
}

export async function requireAdmin(): Promise<SessionContext> {
  const ctx = await requireUser("/admin/dashboard");
  if (!ctx.isAdmin) redirect("/unauthorized");
  // Two-factor is mandatory for admin/owner. Enforced again by the API (mfa_required) and the database (is_admin() → aal2).
  if (ctx.aal !== "aal2") {
    const here = (await headers()).get("x-apex-path") ?? "";
    redirect(`/mfa?next=${encodeURIComponent(here.startsWith("/admin") ? here : "/admin/dashboard")}`);
  }
  return ctx;
}
