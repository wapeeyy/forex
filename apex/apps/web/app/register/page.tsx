import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <AuthShell
      title="Create account"
      subtitle="Request early access to APEX."
      footer={<>Already registered? <Link href="/login" className="text-foreground underline-offset-4 hover:underline">Log in</Link></>}
    >
      <form className="grid gap-5" aria-disabled="true">
        <fieldset disabled className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="name">Full name</Label>
            <Input id="name" name="name" autoComplete="name" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">Password</Label>
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} />
            <p className="text-xs text-subtle">At least 12 characters.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ib">IB code <span className="text-subtle">(optional)</span></Label>
            <Input id="ib" name="ib" autoComplete="off" />
            <p className="text-xs text-subtle">Discount applies only after the IB link is verified.</p>
          </div>
          <Button type="submit" size="lg">Create account</Button>
          <p className="text-xs leading-relaxed text-subtle">
            By creating an account you acknowledge that leveraged trading carries a high risk of loss.
          </p>
        </fieldset>
      </form>
    </AuthShell>
  );
}
