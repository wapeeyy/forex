/** Risk keys, units and bounds — mirrors public.risk_bounds() (database is authoritative). */
export const RISK_KEYS = [
  { key: "max_daily_loss_pct", label: "Max daily loss", unit: "% of day-start balance", min: 0.1, max: 50, int: false },
  { key: "max_drawdown_pct", label: "Max drawdown", unit: "% below peak equity", min: 0.5, max: 90, int: false },
  { key: "max_positions", label: "Max open positions", unit: "positions", min: 1, max: 500, int: true },
  { key: "max_lot", label: "Max lot per position", unit: "lots", min: 0.01, max: 100, int: false },
  { key: "max_exposure_lots", label: "Max total exposure", unit: "lots", min: 0.01, max: 1000, int: false },
  { key: "risk_per_trade_pct", label: "Risk per trade", unit: "% of balance", min: 0.01, max: 10, int: false },
] as const;
export type RiskKey = (typeof RISK_KEYS)[number]["key"];

export function validateRisk(values: Record<string, string>, ceilings: Record<string, number> = {}): { errors: Record<string, string>; parsed: Record<string, number> } {
  const errors: Record<string, string> = {}, parsed: Record<string, number> = {};
  for (const k of RISK_KEYS) {
    const raw = (values[k.key] ?? "").trim();
    if (raw === "") continue;                         // not set = no customer limit (admin ceiling may still apply)
    const n = Number(raw);
    if (!Number.isFinite(n)) { errors[k.key] = "Enter a number"; continue; }
    if (k.int && !Number.isInteger(n)) { errors[k.key] = "Whole number only"; continue; }
    if (n < k.min || n > k.max) { errors[k.key] = `Between ${k.min} and ${k.max}`; continue; }
    const c = ceilings[k.key];
    if (c != null && n > c) { errors[k.key] = `Cannot exceed the admin limit of ${c}`; continue; }
    parsed[k.key] = n;
  }
  return { errors, parsed };
}

export interface RiskCheck { key: RiskKey; unit: string; limit: number; value: number | null; status: "ok" | "breach" | "unknown"; source: string; note?: string }
