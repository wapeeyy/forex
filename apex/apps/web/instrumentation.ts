import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry-options";

export async function register() {
  if (sentryOptions.enabled && (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge")) Sentry.init(sentryOptions);
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Loud startup warning if Turnstile and Supabase Auth CAPTCHA disagree (see /api/health).
    const { checkCaptchaConfig, captchaWarning } = await import("@/lib/captcha-check");
    checkCaptchaConfig().then((s) => {
      const w = captchaWarning(s);
      if (w) console.error(`\n!!!!!!!! APEX SECURITY WARNING !!!!!!!!\n${w}\n!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!\n`);
    }).catch(() => {});
  }
}

export const onRequestError = Sentry.captureRequestError;
