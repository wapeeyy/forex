/** Manual order ticket validation + risk/reward maths. UI only — nothing is sent anywhere. */
export interface Ticket { symbol: string; side: "BUY" | "SELL"; lots: number; entry: number; sl: number | null; tp: number | null }
export const LOT_MIN = 0.01, LOT_STEP = 0.01, LOT_MAX = 100;

export function validateTicket(t: Ticket, maxLot = LOT_MAX): Partial<Record<keyof Ticket, string>> {
  const e: Partial<Record<keyof Ticket, string>> = {};
  if (!/^[A-Za-z0-9._#+-]{1,32}$/.test(t.symbol)) e.symbol = "Choose a symbol";
  if (t.side !== "BUY" && t.side !== "SELL") e.side = "Choose BUY or SELL";
  if (!Number.isFinite(t.lots) || t.lots < LOT_MIN) e.lots = `Minimum ${LOT_MIN} lots`;
  else if (t.lots > maxLot) e.lots = `Maximum ${maxLot} lots`;
  else if (Math.abs(Math.round(t.lots / LOT_STEP) * LOT_STEP - t.lots) > 1e-9) e.lots = `Lots must be in steps of ${LOT_STEP}`;
  if (!Number.isFinite(t.entry) || t.entry <= 0) e.entry = "Enter a positive price";
  if (t.sl != null) {
    if (!Number.isFinite(t.sl) || t.sl <= 0) e.sl = "Stop loss must be a positive price";
    else if (Number.isFinite(t.entry) && (t.side === "BUY" ? t.sl >= t.entry : t.sl <= t.entry)) e.sl = t.side === "BUY" ? "BUY stop loss must be below entry" : "SELL stop loss must be above entry";
  }
  if (t.tp != null) {
    if (!Number.isFinite(t.tp) || t.tp <= 0) e.tp = "Take profit must be a positive price";
    else if (Number.isFinite(t.entry) && (t.side === "BUY" ? t.tp <= t.entry : t.tp >= t.entry)) e.tp = t.side === "BUY" ? "BUY take profit must be above entry" : "SELL take profit must be below entry";
  }
  return e;
}

/** Reward ÷ risk in price distance. null when SL or TP is missing (risk is NOT treated as zero). */
export function riskReward(t: Ticket): number | null {
  if (t.sl == null || t.tp == null) return null;
  const risk = Math.abs(t.entry - t.sl), reward = Math.abs(t.tp - t.entry);
  if (risk === 0) return null;
  return Math.round((reward / risk) * 100) / 100;
}
