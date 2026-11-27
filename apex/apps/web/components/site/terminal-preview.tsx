import { Pause, Play, Square } from "lucide-react";
import { demoAccount, demoEquityCurve } from "@/lib/demo";
import { DemoLabel } from "./demo-label";
import { Sparkline } from "./sparkline";
import { StatusBadge } from "./status-badge";

const money = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Static illustration of the AUTO terminal. Uses DEMO data only. */
export function TerminalPreview() {
  const a = demoAccount;
  const stats = [
    { k: "Balance", v: money(a.balance) },
    { k: "Equity", v: money(a.equity) },
    { k: "Daily P/L", v: `+${money(a.dailyPl)}`, tone: "text-positive" },
    { k: "Drawdown", v: `${(a.drawdown * 100).toFixed(1)}%` },
  ];
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-surface shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="eyebrow !tracking-[0.18em] text-foreground">AUTO</span>
          <span className="text-xs text-subtle">{a.label}</span>
        </div>
        <DemoLabel />
      </div>

      <div className="grid grid-cols-2 border-b border-border sm:grid-cols-4">
        {stats.map((s, i) => (
          <div key={s.k} className={`px-4 py-4 sm:px-5 ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t sm:border-t-0" : ""} sm:border-l sm:first:border-l-0 border-border`}>
            <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{s.k}</p>
            <p className={`num mt-1.5 text-lg font-medium sm:text-xl ${s.tone ?? ""}`}>{s.v}</p>
          </div>
        ))}
      </div>

      <div className="px-2 pt-4 sm:px-3">
        <Sparkline data={demoEquityCurve()} className="h-32 w-full sm:h-40" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="text-xs text-subtle">EA</span>
          <StatusBadge state="PAUSED" />
          <span className="hidden text-xs text-subtle sm:inline">confirmed by agent · 2s ago</span>
        </div>
        <div className="flex gap-1.5" aria-hidden>
          {[Play, Pause, Square].map((I, i) => (
            <span key={i} className="grid size-8 place-items-center rounded-md border border-border-strong text-muted">
              <I className="size-3.5" />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
