import Link from "next/link";
import { Info } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center px-4 py-28">
      <div className="grid-lines pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_60%)]" />
      <div className="relative w-full max-w-[400px]">
        <LogoMark className="size-8" />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted">{subtitle}</p>
        <div
          role="status"
          className="mt-8 flex gap-3 rounded-lg border border-info/25 bg-info/[0.06] p-3.5 text-[13px] leading-relaxed text-info"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Accounts open in Phase 2 when Supabase authentication is connected. This form is a preview and does not submit.</span>
        </div>
        <div className="mt-6">{children}</div>
        <p className="mt-8 text-center text-sm text-muted">{footer}</p>
        <p className="mt-10 text-center text-xs text-subtle">
          <Link href="/" className="hover:text-muted">← Back to APEX</Link>
        </p>
      </div>
    </div>
  );
}
