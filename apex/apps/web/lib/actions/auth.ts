"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { siteUrl, supabaseEnv } from "@/lib/supabase/env";
import { hasErrors, safeNext, validateEmail, validateLogin, validateNewPassword, validateRegister } from "@/lib/validation";
import { checkInvite, INVITE_REJECTED, inviteOnly } from "@/lib/beta";
import { allow, clientIp, RATE_LIMITED } from "@/lib/rate-limit";
import type { FormState } from "./state";

const NOT_CONFIGURED: FormState = { error: "Authentication is not configured on this deployment yet." };

function authMessage(code: string | undefined, fallback: string): string {
  switch (code) {
    case "invalid_credentials": return "Incorrect email or password.";
    case "email_not_confirmed": return "Please verify your email first. Check your inbox or resend the verification email.";
    case "user_banned": return "This account has been disabled. Contact support.";
    case "weak_password": return "Choose a stronger password.";
    case "captcha_failed": return CAPTCHA_FAILED;
    case "same_password": return "Your new password must be different from the old one.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit": return "Too many attempts. Please wait a minute and try again.";
    default: return fallback;
  }
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** Turnstile token (verified by Supabase Auth when CAPTCHA protection is on). Missing → friendly error, no Auth call. */
function captcha(fd: FormData): { token?: string; error?: string } {
  if (!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return {};
  const token = str(fd, "captchaToken");
  return token ? { token } : { error: "Please complete the security check." };
}
const CAPTCHA_FAILED = "The security check failed or expired. Please try again.";

export async function signUpAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!supabaseEnv()) return NOT_CONFIGURED;
  const input = { fullName: str(fd, "fullName"), email: str(fd, "email").trim().toLowerCase(), password: str(fd, "password"), confirm: str(fd, "confirm"), terms: fd.get("terms") === "on" };
  const values = { fullName: input.fullName, email: input.email, invite: str(fd, "invite") };
  const fieldErrors = validateRegister(input);
  if (hasErrors(fieldErrors)) return { fieldErrors, values };
  const invite = checkInvite(str(fd, "invite"));
  if (invite) return { fieldErrors: { invite }, values };
  const cap = captcha(fd);
  if (cap.error) return { error: cap.error, values };
  const ip = await clientIp();
  if (!(await allow([["signup_ip", ip, 5, 600], ["signup_email", input.email, 3, 3600]]))) return { error: RATE_LIMITED, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: { data: { full_name: input.fullName.trim(), ...(inviteOnly() ? { invite_code: str(fd, "invite").trim() } : {}) }, emailRedirectTo: `${siteUrl()}/auth/callback?next=/app/dashboard`, captchaToken: cap.token },
  });
  // Existing addresses get the same response as new ones (no account enumeration).
  if (error && error.code !== "user_already_exists") {
    // The DB invite gate rejects the insert → Auth reports a generic database error.
    if (inviteOnly() && (error.code === "unexpected_failure" || error.status === 500)) return { fieldErrors: { invite: INVITE_REJECTED }, values };
    if (error.code === "weak_password") return { fieldErrors: { password: authMessage(error.code, error.message) }, values };
    return { error: authMessage(error.code, "We couldn't create your account. Please try again."), values };
  }
  redirect(`/verify-email?sent=1&email=${encodeURIComponent(input.email)}`);
}

export async function signInAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!supabaseEnv()) return NOT_CONFIGURED;
  const input = { email: str(fd, "email").trim().toLowerCase(), password: str(fd, "password") };
  const values = { email: input.email };
  const fieldErrors = validateLogin(input);
  if (hasErrors(fieldErrors)) return { fieldErrors, values };
  const cap = captcha(fd);
  if (cap.error) return { error: cap.error, values };
  const ip = await clientIp();
  if (!(await allow([["login_ip", ip, 20, 300], ["login_email", input.email, 10, 300]]))) return { error: RATE_LIMITED, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ ...input, options: { captchaToken: cap.token } });
  if (error) {
    return { error: authMessage(error.code, "Sign in failed. Please try again."), values: { ...values, code: error.code ?? "" } };
  }
  redirect(safeNext(str(fd, "next")));
}

export async function forgotPasswordAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!supabaseEnv()) return NOT_CONFIGURED;
  const email = str(fd, "email").trim().toLowerCase();
  const err = validateEmail(email);
  if (err) return { fieldErrors: { email: err }, values: { email } };
  const cap = captcha(fd);
  if (cap.error) return { error: cap.error, values: { email } };
  if (!(await allow([["mail_ip", await clientIp(), 5, 600], ["mail_email", email, 3, 600]]))) return { error: RATE_LIMITED, values: { email } };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl()}/auth/callback?next=/reset-password`, captchaToken: cap.token });
  if (error?.code === "captcha_failed") return { error: CAPTCHA_FAILED, values: { email } };
  if (error && (error.code === "over_email_send_rate_limit" || error.status === 429)) return { error: authMessage(error.code, ""), values: { email } };
  // Same message whether or not the address exists.
  return { ok: true, message: "If an account exists for that email, a reset link is on its way. The link expires in 1 hour." };
}

export async function resetPasswordAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!supabaseEnv()) return NOT_CONFIGURED;
  const password = str(fd, "password");
  const fieldErrors = validateNewPassword(password, str(fd, "confirm"));
  if (hasErrors(fieldErrors)) return { fieldErrors };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Your reset link has expired. Request a new one." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: authMessage(error.code, "Could not update your password.") };
  // Sign out other sessions after a reset.
  await supabase.auth.signOut({ scope: "others" });
  redirect("/app/dashboard?password=updated");
}

export async function resendVerificationAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!supabaseEnv()) return NOT_CONFIGURED;
  const email = str(fd, "email").trim().toLowerCase();
  const err = validateEmail(email);
  if (err) return { fieldErrors: { email: err }, values: { email } };
  const cap = captcha(fd);
  if (cap.error) return { error: cap.error, values: { email } };
  if (!(await allow([["mail_ip", await clientIp(), 5, 600], ["mail_email", email, 3, 600]]))) return { error: RATE_LIMITED, values: { email } };
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${siteUrl()}/auth/callback?next=/app/dashboard`, captchaToken: cap.token } });
  if (error?.code === "captcha_failed") return { error: CAPTCHA_FAILED, values: { email } };
  if (error && (error.code === "over_email_send_rate_limit" || error.status === 429)) return { error: authMessage(error.code, ""), values: { email } };
  return { ok: true, message: "If that address is waiting for verification, a new link has been sent.", values: { email } };
}

export async function changePasswordAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!supabaseEnv()) return NOT_CONFIGURED;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) redirect("/login");
  const current = str(fd, "current");
  const password = str(fd, "password");
  const fieldErrors = validateNewPassword(password, str(fd, "confirm"));
  if (!current) fieldErrors.current = "Enter your current password";
  if (hasErrors(fieldErrors)) return { fieldErrors };
  // Re-authenticate before changing the password.
  const { error: reauth } = await supabase.auth.signInWithPassword({ email: user.email, password: current });
  if (reauth) return { fieldErrors: { current: "Current password is incorrect" } };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: authMessage(error.code, "Could not update your password.") };
  await supabase.auth.signOut({ scope: "others" });
  return { ok: true, message: "Password updated. Other devices have been signed out." };
}

export async function signOutEverywhereAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "global" });
  redirect("/login?signed_out=1");
}

