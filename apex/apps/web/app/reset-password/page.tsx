import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/site/auth-shell";
import { ResetPasswordForm } from "@/components/auth/forms";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getSessionContext } from "@/lib/auth";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  // A valid recovery link creates a short-lived session (see /auth/confirm). Without it, the link is expired/invalid.
  const ctx = await getSessionContext();
  return (
    <AuthShell title="Choose a new password" subtitle={ctx ? <>For {ctx.email}</> : undefined}>
      {ctx ? (
        <ResetPasswordForm />
      ) : (
        <div className="grid gap-5">
          <Alert tone="error">This reset link is invalid or has expired.</Alert>
          <Button asChild size="lg"><Link href="/forgot-password">Request a new link</Link></Button>
        </div>
      )}
    </AuthShell>
  );
}
