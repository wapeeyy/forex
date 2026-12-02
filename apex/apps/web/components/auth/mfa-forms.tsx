"use client";
import { useActionState, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, SubmitButton } from "@/components/ui/form";
import { initialState } from "@/lib/actions/state";
import { startTotpEnrollAction, verifyTotpAction, type EnrollResult } from "@/lib/actions/mfa";

export function TotpVerifyForm({ factorId, next }: { factorId: string; next: string }) {
  const [state, action] = useActionState(verifyTotpAction, initialState);
  return (
    <form action={action} className="grid gap-5" noValidate>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="factorId" value={factorId} />
      <input type="hidden" name="next" value={next} />
      <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456"
        error={state.fieldErrors?.code} required autoFocus />
      <SubmitButton size="lg" pendingText="Verifying…">Verify</SubmitButton>
    </form>
  );
}

export function TotpEnroll({ next }: { next: string }) {
  const [enroll, setEnroll] = useState<EnrollResult | null>(null);
  const [pending, start] = useTransition();
  if (!enroll?.factorId) {
    return (
      <div className="grid gap-5">
        {enroll?.error && <Alert tone="error">{enroll.error}</Alert>}
        <p className="text-sm leading-relaxed text-muted">
          Admin access needs two-factor authentication. Install an authenticator app (Google Authenticator, Microsoft Authenticator,
          1Password, Authy) on your phone, then continue.
        </p>
        <Button size="lg" disabled={pending} onClick={() => start(async () => setEnroll(await startTotpEnrollAction()))}>
          {pending ? "Preparing…" : "Set up authenticator"}
        </Button>
      </div>
    );
  }
  return (
    <div className="grid gap-6">
      <ol className="grid gap-2 text-sm text-muted">
        <li>1. Scan this QR code with your authenticator app.</li>
        <li>2. Enter the 6-digit code it shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- data: URL SVG from Supabase Auth */}
      <img src={enroll.qr} alt="QR code for your authenticator app" className="size-48 rounded-lg bg-white p-2" />
      <div className="grid gap-1.5 text-xs text-subtle">
        Can&apos;t scan? Enter this key manually:
        <code className="num break-all rounded border border-border px-2 py-1.5 text-sm text-foreground" data-totp-secret>{enroll.secret}</code>
      </div>
      <TotpVerifyForm factorId={enroll.factorId} next={next} />
    </div>
  );
}
