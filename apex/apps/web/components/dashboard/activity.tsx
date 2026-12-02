import { Bell } from "lucide-react";
import { ageLabel } from "@/lib/trading/metrics";
import type { ActivityItem } from "@/lib/trading/types";

export function ActivityFeed({ items, now = Date.now(), action }: { items: ActivityItem[]; now?: number; action?: (id: string) => React.ReactNode }) {
  if (!items.length) return <p className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-subtle"><Bell className="size-4" aria-hidden />No activity yet.</p>;
  return (
    <ul>
      {items.map((n) => (
        <li key={n.id} className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5 last:border-b-0">
          <div className="min-w-0"><p className="text-sm font-medium">{n.title}</p><p className="mt-0.5 text-xs text-muted">{n.message}</p><p className="mt-1 text-[11px] text-subtle">{ageLabel(n.at, now)}</p></div>
          {action?.(n.id)}
        </li>
      ))}
    </ul>
  );
}
