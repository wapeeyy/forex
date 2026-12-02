import { deriveDisplayState, type DisplayEaState } from "@/lib/status";
import type { AccountSnapshot, Position } from "./types";

export interface SnapshotStats {
  floatingPl: number;
  openPositions: number;
  totalLots: number;
  buyLots: number;
  sellLots: number;
  marginLevel: number | null;
  winning: number;
  losing: number;
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function positionStats(positions: Position[]): Omit<SnapshotStats, "marginLevel"> {
  let floatingPl = 0, totalLots = 0, buyLots = 0, sellLots = 0, winning = 0, losing = 0;
  for (const p of positions) {
    if (finite(p.profit)) { floatingPl += p.profit; if (p.profit > 0) winning++; else if (p.profit < 0) losing++; }
    if (finite(p.volume)) { totalLots += p.volume; if (p.side === "BUY") buyLots += p.volume; else sellLots += p.volume; }
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { floatingPl: r(floatingPl), openPositions: positions.length, totalLots: r(totalLots), buyLots: r(buyLots), sellLots: r(sellLots), winning, losing };
}

export function snapshotStats(s: AccountSnapshot): SnapshotStats {
  const marginLevel = s.marginLevel ?? (s.margin > 0 ? Math.round((s.equity / s.margin) * 10000) / 100 : null);
  return { ...positionStats(s.positions), marginLevel };
}

/** EA state for display — delegates to the single rule in lib/status.ts. Demo data never shows RUNNING. */
export function snapshotDisplayState(s: AccountSnapshot | null, now = Date.now()): DisplayEaState {
  if (!s || s.source === "demo") return "UNKNOWN";
  return deriveDisplayState({ reportedState: s.eaState, lastHeartbeatAt: s.receivedAt, brokerConnected: s.brokerConnected }, now);
}

export type Freshness = "fresh" | "stale" | "lost" | "none";
export function freshness(s: AccountSnapshot | null, now = Date.now()): Freshness {
  if (!s) return "none";
  const age = now - Date.parse(s.receivedAt);
  if (!Number.isFinite(age)) return "none";
  if (age > 60_000) return "lost";
  if (age > 15_000) return "stale";
  return "fresh";
}

export function ageLabel(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function money(v: number | null | undefined, currency = "USD"): string {
  if (!finite(v)) return "—";
  return `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}
export function signed(v: number | null | undefined): string {
  if (!finite(v)) return "—";
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
