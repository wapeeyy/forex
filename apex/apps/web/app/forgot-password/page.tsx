import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/site/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forms";
import { Alert } from "@/components/ui/alert";

export const metadata: Metadata = { title: "Forgot password" };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <AuthShell
      title="Reset password"
      subtitle="Enter your email and we'll send you a secure reset link."
      footer={<Link href="/login" className="text-foreground underline-offset-4 hover:underline">Back to log in</Link>}
    >
      {error && (
        <Alert tone="error" className="mb-5">
          That reset link has expired, was already used or is invalid. Request a new one below.
        </Alert>
      )}
      <ForgotPasswordForm />
    </AuthShell>
  );
}
