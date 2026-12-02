import { DemoLabel } from "@/components/site/demo-label";
import { cn } from "@/lib/utils";
import type { DataSource } from "@/lib/trading/types";

export function SourceTag({ source }: { source: DataSource }) {
  if (source === "demo") return <DemoLabel />;
  if (source === "simulator") return <DemoLabel text="Simulated bridge — not live" />;
  return null;
}

export function Metric({ label, value, tone, hint, className }: { label: string; value: React.ReactNode; tone?: "pos" | "neg" | "warn"; hint?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("bg-background p-4 sm:p-5", className)} data-metric={label}>
      <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{label}</p>
      <p className={cn("num mt-2 truncate text-lg font-medium sm:text-xl", tone === "pos" && "text-positive", tone === "neg" && "text-negative", tone === "warn" && "text-warning")}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-subtle">{hint}</p>}
    </div>
  );
}
