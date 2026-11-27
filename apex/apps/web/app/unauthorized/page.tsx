import type { Metadata } from "next";
import Link from "next/link";
import { ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Access denied", robots: { index: false } };

export default function UnauthorizedPage() {
  return (
    <div className="flex min-h-[85dvh] flex-col items-center justify-center px-4 text-center">
      <ShieldX className="size-8 text-accent" aria-hidden />
      <p className="num mt-6 text-sm text-subtle">403</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">You don&apos;t have access to this area.</h1>
      <p className="mt-3 max-w-md text-sm text-muted">This section is restricted to APEX administrators. If you believe this is wrong, contact the platform owner.</p>
      <Button asChild variant="outline" className="mt-8"><Link href="/app/dashboard">Back to dashboard</Link></Button>
    </div>
  );
}
