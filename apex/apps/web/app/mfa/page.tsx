import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/site/auth-shell";
import { TotpEnroll, TotpVerifyForm } from "@/components/auth/mfa-forms";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/validation";

export const metadata: Metadata = { title: "Two-factor authentication", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next: rawNext } = await searchParams;
  const next = safeNext(rawNext, "/admin/dashboard");
  const ctx = await requireUser(`/mfa?next=${encodeURIComponent(next)}`);
  if (ctx.aal === "aal2") redirect(next);
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const verified = data?.totp.find((f) => f.status === "verified");
  return (
    <AuthShell
      title={verified ? "Enter your code" : "Set up two-factor"}
      subtitle={verified ? "Open your authenticator app and enter the current 6-digit code." : "Required for admin and owner accounts."}
    >
      {verified ? <TotpVerifyForm factorId={verified.id} next={next} /> : <TotpEnroll next={next} />}
    </AuthShell>
  );
}
