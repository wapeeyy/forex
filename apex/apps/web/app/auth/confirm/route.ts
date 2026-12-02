import { publicOrigin } from "@/lib/supabase/env";
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/validation";

const TYPES: EmailOtpType[] = ["email", "signup", "recovery", "email_change", "invite", "magiclink"];

/**
 * Email link handler (token_hash flow). Works when the link is opened on a different
 * device/browser than the one that signed up — important for iPhone Mail.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = publicOrigin(url.origin);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const next = safeNext(url.searchParams.get("next"));
  const isRecovery = type === "recovery";
  const fail = (code: string) =>
    NextResponse.redirect(new URL(isRecovery ? `/forgot-password?error=${code}` : `/verify-email?error=${code}`, origin));

  if (!tokenHash || !type || !TYPES.includes(type)) return fail("invalid_link");

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  // GoTrue reports expired and unknown tokens identically (otp_expired) — treat both as an unusable link.
  if (error) return fail("invalid_link");

  return NextResponse.redirect(new URL(isRecovery ? "/reset-password" : `${next}${next.includes("?") ? "&" : "?"}verified=1`, origin));
}
