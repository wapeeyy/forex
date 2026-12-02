import "server-only";

/**
 * Private-beta invite gate — UX side only. The DATABASE enforces it (migration 20261202000012: platform flag
 * `beta_invite_only` + BEFORE INSERT trigger on auth.users), so a direct Supabase Auth sign-up without a valid
 * invite never creates an account. Invites are created by an admin (RPC admin_create_invite) and stored hashed.
 *
 *   APEX_BETA_INVITE_ONLY=true  → show the invite-code field and require it before calling Auth.
 * Keep this env flag and the DB flag in the same state (docs/LAUNCH-READINESS.md).
 */
export function inviteOnly(): boolean {
  return (process.env.APEX_BETA_INVITE_ONLY ?? "").toLowerCase() === "true";
}

/** Returns an error message, or "" when the sign-up may be sent to Auth (which then validates the code). */
export function checkInvite(code: string): string {
  if (!inviteOnly()) return "";
  const c = code.trim();
  if (!c) return "APEX is invite-only during early access. Enter your invite code.";
  if (c.length < 10 || c.length > 80) return "That invite code is not valid.";
  return "";
}

export const INVITE_REJECTED = "That invite code is not valid, has expired or has already been used.";
