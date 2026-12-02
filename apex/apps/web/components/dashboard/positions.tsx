import { Layers } from "lucide-react";
import { signed } from "@/lib/trading/metrics";
import type { Position } from "@/lib/trading/types";
import { cn } from "@/lib/utils";

const px = (v: number | null) => (v == null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: 5 }));

/** Table on desktop, stacked cards on iPhone. Read-only: no close/modify controls here. */
export function PositionsList({ positions, emptyText = "No open positions." }: { positions: Position[]; emptyText?: string }) {
  if (!positions.length) {
    return <p className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-subtle"><Layers className="size-4" aria-hidden />{emptyText}</p>;
  }
  return (
    <>
      <ul className="divide-y divide-border sm:hidden" aria-label="Open positions">
        {positions.map((p) => (
          <li key={p.ticket} className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-sm font-medium"><span className={p.side === "BUY" ? "text-positive" : "text-negative"}>{p.side}</span> {p.volume.toFixed(2)} {p.symbol}</p>
              <p className="num mt-0.5 text-xs text-subtle">@ {px(p.openPrice)} · SL {px(p.sl)} · TP {px(p.tp)}</p>
            </div>
            <p className={cn("num text-sm", p.profit > 0 ? "text-positive" : p.profit < 0 ? "text-negative" : "")}>{signed(p.profit)}</p>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead className="text-[11px] uppercase tracking-[0.12em] text-subtle">
            <tr className="border-b border-border text-left">
              {["Ticket", "Symbol", "Side", "Lots", "Open", "Current", "SL", "TP", "P/L"].map((h) => <th key={h} className={cn("px-4 py-3 font-medium", h === "P/L" && "text-right")}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr key={p.ticket} className="border-b border-border last:border-b-0">
                <td className="num px-4 py-3 text-xs text-muted">{p.ticket}</td>
                <td className="px-4 py-3">{p.symbol}</td>
                <td className={cn("px-4 py-3 font-medium", p.side === "BUY" ? "text-positive" : "text-negative")}>{p.side}</td>
                <td className="num px-4 py-3">{p.volume.toFixed(2)}</td>
                <td className="num px-4 py-3">{px(p.openPrice)}</td>
                <td className="num px-4 py-3">{px(p.currentPrice)}</td>
                <td className="num px-4 py-3 text-muted">{px(p.sl)}</td>
                <td className="num px-4 py-3 text-muted">{px(p.tp)}</td>
                <td className={cn("num px-4 py-3 text-right", p.profit > 0 ? "text-positive" : p.profit < 0 ? "text-negative" : "")}>{signed(p.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
