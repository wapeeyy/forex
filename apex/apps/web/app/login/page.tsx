import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/site/auth-shell";
import { LoginForm } from "@/components/auth/forms";
import { Alert } from "@/components/ui/alert";
import { safeNext } from "@/lib/validation";

export const metadata: Metadata = { title: "Log in" };

const notices: Record<string, { tone: "success" | "error" | "warning" | "info"; text: string }> = {
  signed_out: { tone: "success", text: "You have been signed out." },
  disabled: { tone: "error", text: "This account has been disabled. Contact support if you think this is a mistake." },
  not_configured: { tone: "warning", text: "Authentication is not configured on this deployment yet." },
  session_expired: { tone: "info", text: "Your session expired. Please sign in again." },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const key = sp.signed_out ? "signed_out" : sp.error;
  const n = key ? notices[key] : undefined;
  return (
    <AuthShell
      title="Log in"
      subtitle="Access your APEX terminal."
      footer={<>No account yet? <Link href="/register" className="text-foreground underline-offset-4 hover:underline">Create one</Link></>}
    >
      <LoginForm next={sp.next ? safeNext(sp.next) : undefined} notice={n ? <Alert tone={n.tone}>{n.text}</Alert> : undefined} />
    </AuthShell>
  );
}
