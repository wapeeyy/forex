import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/site/auth-shell";
import { RegisterForm } from "@/components/auth/forms";
import { inviteOnly } from "@/lib/beta";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";   // invite flag is read at request time

export default function RegisterPage() {
  return (
    <AuthShell
      title="Create account"
      subtitle="Request early access to APEX. You'll verify your email next."
      footer={<>Already registered? <Link href="/login" className="text-foreground underline-offset-4 hover:underline">Log in</Link></>}
    >
      <RegisterForm inviteOnly={inviteOnly()} />
    </AuthShell>
  );
}
