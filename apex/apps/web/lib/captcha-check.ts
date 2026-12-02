import { supabaseEnv } from "@/lib/supabase/env";

export type CaptchaStatus = "ok" | "off" | "auth_captcha_off" | "site_key_missing" | "unknown";

/**
 * Detects a CAPTCHA mismatch between the web app and Supabase Auth, without secrets:
 * sends a password-recovery request for a reserved, non-existent address WITHOUT a captcha token.
 *   Auth replies captcha_failed → Supabase CAPTCHA is ON.   Any other reply → it is OFF.
 * Mismatches:
 *   site key set, Auth CAPTCHA off  → "auth_captcha_off"  (widget shown but bots can call Auth directly)
 *   site key missing, Auth CAPTCHA on → "site_key_missing" (every login/sign-up fails)
 */
export async function checkCaptchaConfig(fetchImpl: typeof fetch = fetch): Promise<CaptchaStatus> {
  const env = supabaseEnv();
  if (!env) return "unknown";
  const siteKey = !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  let authOn: boolean;
  try {
    const r = await fetchImpl(`${env.url}/auth/v1/recover`, {
      method: "POST",
      headers: { apikey: env.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "captcha-probe@apex-config-check.invalid" }),
      signal: AbortSignal.timeout(5000),
    });
    const body = await r.json().catch(() => ({}));
    authOn = body?.error_code === "captcha_failed" || /captcha/i.test(String(body?.msg ?? body?.message ?? ""));
  } catch {
    return "unknown";
  }
  if (siteKey && authOn) return "ok";
  if (!siteKey && !authOn) return "off";
  return siteKey ? "auth_captcha_off" : "site_key_missing";
}

export function captchaWarning(s: CaptchaStatus): string | null {
  if (s === "auth_captcha_off")
    return "NEXT_PUBLIC_TURNSTILE_SITE_KEY is set but Supabase Auth CAPTCHA is OFF — bots can still call the Auth API directly. Enable it: Supabase → Authentication → Attack Protection → CAPTCHA (Turnstile + secret key).";
  if (s === "site_key_missing")
    return "Supabase Auth CAPTCHA is ON but NEXT_PUBLIC_TURNSTILE_SITE_KEY is not set — every sign-up and login will fail.";
  return null;
}
