import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";

export type CheckState = "ok" | "down" | "idle";
export interface SystemCheck { name: string; state: CheckState; detail: string }

const icon = { ok: CheckCircle2, down: XCircle, idle: CircleDashed };
const tone = { ok: "text-positive", down: "text-negative", idle: "text-subtle" };

export function SystemStatus({ checks }: { checks: SystemCheck[] }) {
  return (
    <ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4" aria-label="System status">
      {checks.map((c) => {
        const I = icon[c.state];
        return (
          <li key={c.name} className="flex items-start gap-3 bg-background p-4" data-check={c.name} data-state={c.state}>
            <I className={`mt-0.5 size-4 shrink-0 ${tone[c.state]}`} aria-hidden />
            <div className="min-w-0"><p className="text-sm font-medium">{c.name}</p><p className="mt-0.5 text-xs text-subtle">{c.detail}</p></div>
          </li>
        );
      })}
    </ul>
  );
}
