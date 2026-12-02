import { publicOrigin } from "@/lib/supabase/env";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/validation";

/** PKCE code exchange (default Supabase email templates). */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = publicOrigin(url.origin);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  const errorCode = url.searchParams.get("error_code");
  const recovery = next === "/reset-password";
  const fail = (c: string) => NextResponse.redirect(new URL(recovery ? `/forgot-password?error=${c}` : `/verify-email?error=${c}`, origin));

  if (errorCode) return fail(errorCode === "otp_expired" ? "expired" : "invalid_link");
  if (!code) return fail("invalid_link");
  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail("invalid_link");
  return NextResponse.redirect(new URL(next, origin));
}
