"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Field, SubmitButton } from "@/components/ui/form";
import { initialState } from "@/lib/actions/state";
import { forgotPasswordAction, resendVerificationAction, resetPasswordAction, signInAction, signUpAction } from "@/lib/actions/auth";
import { PASSWORD_RULES } from "@/lib/validation";
import { cn } from "@/lib/utils";
import { Turnstile } from "./turnstile";

function PasswordChecklist({ value }: { value: string }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs" aria-label="Password requirements">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.id} className={cn("flex items-center gap-1.5", ok ? "text-positive" : "text-subtle")}>
            <Check className={cn("size-3", !ok && "opacity-30")} aria-hidden />
            {r.label}
          </li>
        );
      })}
    </ul>
  );
}

export function LoginForm({ next, notice }: { next?: string; notice?: React.ReactNode }) {
  const [state, action] = useActionState(signInAction, initialState);
  return (
    <form action={action} className="grid gap-5" noValidate>
      {notice}
      {state.error && (
        <Alert tone="error">
          {state.error}
          {state.values?.code === "email_not_confirmed" && (
            <>
              {" "}
              <Link className="underline" href={`/verify-email?email=${encodeURIComponent(state.values.email ?? "")}`}>
                Resend verification
              </Link>
            </>
          )}
        </Alert>
      )}
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com"
        defaultValue={state.values?.email} error={state.fieldErrors?.email} required />
      <div className="grid gap-2">
        <Field label="Password" name="password" type="password" autoComplete="current-password" error={state.fieldErrors?.password} required />
        <Link href="/forgot-password" className="justify-self-end text-xs text-muted hover:text-foreground">
          Forgot password?
        </Link>
      </div>
      <Turnstile resetKey={state} />
      <SubmitButton size="lg" pendingText="Signing in…">Log in</SubmitButton>
    </form>
  );
}

function LegalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} target="_blank" rel="noopener" className="text-foreground underline underline-offset-4">{children}</Link>;
}

export function RegisterForm({ inviteOnly = false }: { inviteOnly?: boolean }) {
  const [state, action] = useActionState(signUpAction, initialState);
  const [pw, setPw] = useState("");
  return (
    <form action={action} className="grid gap-5" noValidate>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {inviteOnly && (
        <Field label="Invite code" name="invite" autoComplete="off" defaultValue={state.values?.invite} error={state.fieldErrors?.invite}
          hint="APEX is invite-only during the private beta." required />
      )}
      <Field label="Full name" name="fullName" autoComplete="name" defaultValue={state.values?.fullName} error={state.fieldErrors?.fullName} required />
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com"
        defaultValue={state.values?.email} error={state.fieldErrors?.email} required />
      <div className="grid gap-2.5">
        <Field label="Password" name="password" type="password" autoComplete="new-password" value={pw}
          onChange={(e) => setPw(e.target.value)} error={state.fieldErrors?.password} required />
        <PasswordChecklist value={pw} />
      </div>
      <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" error={state.fieldErrors?.confirm} required />
      <div className="grid gap-1.5">
        <label className="flex items-start gap-3 text-[13px] leading-relaxed text-muted">
          <input type="checkbox" name="terms" className="mt-1 size-4 shrink-0 accent-[var(--accent)]" aria-invalid={!!state.fieldErrors?.terms} />
          <span>
            I accept the APEX <LegalLink href="/terms">Terms and Conditions</LegalLink> and <LegalLink href="/privacy">Privacy Policy</LegalLink>,
            and I have read the <LegalLink href="/risk-disclosure">Risk Disclosure</LegalLink>: leveraged trading carries a high risk of loss.
          </span>
        </label>
        {state.fieldErrors?.terms && <p className="text-xs text-negative">{state.fieldErrors.terms}</p>}
      </div>
      <Turnstile resetKey={state} />
      <SubmitButton size="lg" pendingText="Creating account…">Create account</SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, initialState);
  if (state.ok) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form action={action} className="grid gap-5" noValidate>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" defaultValue={state.values?.email}
        error={state.fieldErrors?.email} required />
      <Turnstile resetKey={state} />
      <SubmitButton size="lg" pendingText="Sending…">Send reset link</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm() {
  const [state, action] = useActionState(resetPasswordAction, initialState);
  const [pw, setPw] = useState("");
  return (
    <form action={action} className="grid gap-5" noValidate>
      {state.error && (
        <Alert tone="error">
          {state.error} <Link className="underline" href="/forgot-password">Request a new link</Link>
        </Alert>
      )}
      <div className="grid gap-2.5">
        <Field label="New password" name="password" type="password" autoComplete="new-password" value={pw}
          onChange={(e) => setPw(e.target.value)} error={state.fieldErrors?.password} required />
        <PasswordChecklist value={pw} />
      </div>
      <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" error={state.fieldErrors?.confirm} required />
      <SubmitButton size="lg" pendingText="Updating…">Update password</SubmitButton>
    </form>
  );
}

export function ResendVerificationForm({ email }: { email?: string }) {
  const [state, action] = useActionState(resendVerificationAction, initialState);
  return (
    <form action={action} className="grid gap-4" noValidate>
      {state.ok && <Alert tone="success">{state.message}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" defaultValue={state.values?.email ?? email}
        error={state.fieldErrors?.email} required />
      <Turnstile resetKey={state} />
      <SubmitButton variant="outline" size="lg" pendingText="Sending…">Resend verification email</SubmitButton>
    </form>
  );
}
