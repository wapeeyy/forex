import "server-only";
import { timingSafeEqual } from "node:crypto";

/**
 * Private-beta invite gate (server-side only).
 *   APEX_BETA_INVITE_ONLY=true            → sign-up needs a code
 *   APEX_BETA_INVITE_CODES=code1,code2    → accepted codes (keep secret; rotate by editing the env var)
 * Default: OFF. If the flag is on but no codes are configured, sign-up is closed (fail closed).
 */
export function inviteOnly(): boolean {
  return (process.env.APEX_BETA_INVITE_ONLY ?? "").toLowerCase() === "true";
}

function codes(): string[] {
  return (process.env.APEX_BETA_INVITE_CODES ?? "").split(",").map((c) => c.trim()).filter((c) => c.length >= 6);
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Returns an error message, or "" when sign-up may proceed. */
export function checkInvite(code: string): string {
  if (!inviteOnly()) return "";
  const c = code.trim();
  if (!c) return "APEX is invite-only during the beta. Enter your invite code.";
  return codes().some((k) => same(k, c)) ? "" : "That invite code is not valid.";
}
