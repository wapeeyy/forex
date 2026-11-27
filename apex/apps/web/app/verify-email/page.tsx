import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { AuthShell } from "@/components/site/auth-shell";
import { ResendVerificationForm } from "@/components/auth/forms";
import { Alert } from "@/components/ui/alert";

export const metadata: Metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ sent?: string; email?: string; error?: string }> }) {
  const { sent, email, error } = await searchParams;
  return (
    <AuthShell
      title="Verify your email"
      subtitle="Your account becomes active once your email address is confirmed."
      footer={<>Already verified? <Link href="/login" className="text-foreground underline-offset-4 hover:underline">Log in</Link></>}
    >
      <div className="grid gap-6">
        {error ? (
          <Alert tone="error">
            That verification link has expired, was already used or is invalid. Send a new one below.
          </Alert>
        ) : sent ? (
          <div className="flex gap-4 rounded-lg border border-border bg-surface p-4">
            <MailCheck className="mt-0.5 size-5 shrink-0 text-positive" aria-hidden />
            <p className="text-sm leading-relaxed text-muted">
              We&apos;ve sent a verification link{email ? <> to <span className="text-foreground">{email}</span></> : null}. Open it on any device —
              it expires in 1 hour. Check your spam folder if it doesn&apos;t arrive.
            </p>
          </div>
        ) : null}
        <ResendVerificationForm email={email} />
      </div>
    </AuthShell>
  );
}
