import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <AuthShell
      title="Log in"
      subtitle="Access your APEX terminal."
      footer={<>No account yet? <Link href="/register" className="text-foreground underline-offset-4 hover:underline">Create one</Link></>}
    >
      <form className="grid gap-5" aria-disabled="true">
        <fieldset disabled className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" />
          </div>
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <span className="text-xs text-subtle">Forgot password?</span>
            </div>
            <Input id="password" name="password" type="password" autoComplete="current-password" />
          </div>
          <Button type="submit" size="lg">Log in</Button>
        </fieldset>
      </form>
    </AuthShell>
  );
}
