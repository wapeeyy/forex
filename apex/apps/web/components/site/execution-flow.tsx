import { Smartphone, LayoutDashboard, Server, KeyRound, Cpu, MonitorDot, Cable, Landmark } from "lucide-react";

export const executionHops = [
  { icon: Smartphone, name: "iPhone / Browser", note: "PWA, TLS" },
  { icon: LayoutDashboard, name: "APEX Frontend", note: "Next.js · no secrets" },
  { icon: Server, name: "APEX Backend", note: "FastAPI · validation · RLS" },
  { icon: KeyRound, name: "Command Service", note: "IDs · idempotency · audit" },
  { icon: Cpu, name: "Execution Agent", note: "per-account token · heartbeat" },
  { icon: MonitorDot, name: "MT5 Terminal", note: "isolated per account" },
  { icon: Cable, name: "APEX Bridge / EA", note: "local risk checks" },
  { icon: Landmark, name: "Broker", note: "trade server" },
] as const;

export function ExecutionFlow() {
  return (
    <ol className="relative grid gap-0 rounded-xl border border-border bg-background">
      {executionHops.map((h, i) => (
        <li key={h.name} className="relative flex items-center gap-4 border-b border-border px-4 py-3.5 last:border-b-0 sm:px-5">
          <span className="num w-5 text-[11px] text-subtle">{String(i + 1).padStart(2, "0")}</span>
          <h.icon className={`size-4 shrink-0 ${i === executionHops.length - 1 ? "text-accent" : "text-foreground"}`} aria-hidden />
          <span className="text-sm font-medium">{h.name}</span>
          <span className="ml-auto truncate pl-2 text-right text-xs text-subtle">{h.note}</span>
        </li>
      ))}
    </ol>
  );
}
