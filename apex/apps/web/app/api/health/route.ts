import { NextResponse } from "next/server";
import { checkCaptchaConfig, captchaWarning } from "@/lib/captcha-check";

export const dynamic = "force-dynamic";

/** Public health check. Reports configuration state only — never secrets. */
export async function GET() {
  const captcha = await checkCaptchaConfig();
  const warning = captchaWarning(captcha);
  return NextResponse.json(
    { status: warning ? "degraded" : "ok", captcha, ...(warning ? { warnings: [warning] } : {}), time: new Date().toISOString() },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
