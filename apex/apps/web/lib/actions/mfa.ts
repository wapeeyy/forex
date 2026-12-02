"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnv } from "@/lib/supabase/env";
import { safeNext } from "@/lib/validation";
import { allow, clientIp, RATE_LIMITED } from "@/lib/rate-limit";
import type { FormState } from "./state";

export interface EnrollResult { factorId?: string; qr?: string; secret?: string; error?: string }

/** Start TOTP enrolment for the signed-in user. Unverified leftovers from earlier attempts are removed first. */
export async function startTotpEnrollAction(): Promise<EnrollResult> {
  if (!supabaseEnv()) return { error: "Authentication is not configured." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Your session has expired. Log in again." };
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) {
    if (f.factor_type === "totp" && f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `APEX ${new Date().toISOString().slice(0, 10)}` });
  if (error || !data) return { error: "Could not start two-factor setup. Please try again." };
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** Verify a 6-digit code: upgrades the session to aal2 (required for admin access). */
export async function verifyTotpAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!supabaseEnv()) return { error: "Authentication is not configured." };
  const factorId = String(fd.get("factorId") ?? "");
  const code = String(fd.get("code") ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return { fieldErrors: { code: "Enter the 6-digit code from your authenticator app" } };
  if (!(await allow([["mfa_ip", await clientIp(), 20, 300], ["mfa_factor", factorId || "none", 6, 300]]))) return { error: RATE_LIMITED };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) {
    if (error.status === 429) return { error: "Too many attempts. Wait a minute and try again." };
    return { fieldErrors: { code: "That code is not valid. Check the time on your phone and try the newest code." } };
  }
  redirect(safeNext(String(fd.get("next") ?? ""), "/admin/dashboard"));
}
