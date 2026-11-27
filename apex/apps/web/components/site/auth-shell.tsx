import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center px-4 py-28">
      <div className="grid-lines pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_60%)]" />
      <div className="relative w-full max-w-[400px]">
        <LogoMark className="size-8" />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-muted">{subtitle}</p>}
        <div className="mt-8">{children}</div>
        {footer && <p className="mt-8 text-center text-sm text-muted">{footer}</p>}
        <p className="mt-10 text-center text-xs text-subtle">
          <Link href="/" className="hover:text-muted">← Back to APEX</Link>
        </p>
      </div>
    </div>
  );
}
