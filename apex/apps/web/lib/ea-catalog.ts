/**
 * The owner's EA as shown to customers. Only a curated, customer-facing subset of inputs is listed
 * (risk/lot, daily limits, schedule) — copied from the EA source defaults (WallStreet_SuperScalp_v1.6.mq5).
 * Strategy/signal inputs are intentionally NOT exposed. Editing is not available yet: values are display-only.
 */
export type ParamType = "bool" | "number" | "int";
export interface EaParam { key: string; label: string; type: ParamType; default: number | boolean; unit?: string; min?: number; max?: number; step?: number; help: string; group: string }

export const OWNER_EA = { name: "WallStreet Super Scalp", version: "1.6", symbol: "XAUUSD", magic: 888444, platform: "MT5" } as const;

export const EA_PARAMS: EaParam[] = [
  { group: "Risk & lot", key: "UseRiskLot", label: "Lot from risk", type: "bool", default: true, help: "Lot size is calculated from capital and risk. Off = fixed base lot." },
  { group: "Risk & lot", key: "RiskPerBasketPct", label: "Risk per basket", type: "number", default: 2.5, unit: "% of capital", min: 0.1, max: 20, step: 0.1, help: "Capital at risk if every planned layer of one basket hits its stop loss." },
  { group: "Risk & lot", key: "BaseLot", label: "Base lot", type: "number", default: 0.01, unit: "lots", min: 0.01, max: 100, step: 0.01, help: "Fixed lot, used only when 'Lot from risk' is off." },
  { group: "Risk & lot", key: "MaxLayerLot", label: "Max lot per layer", type: "number", default: 0, unit: "lots (0 = auto)", min: 0, max: 100, step: 0.01, help: "Cap for a single layer. 0 lets the EA derive it from capital and risk." },
  { group: "Risk & lot", key: "MaxTotalLot", label: "Max total lots", type: "number", default: 0, unit: "lots (0 = auto)", min: 0, max: 500, step: 0.01, help: "Cap for all open lots together. 0 = automatic." },
  { group: "Risk & lot", key: "MinMarginLevel", label: "Minimum margin level", type: "number", default: 300, unit: "%", min: 100, max: 5000, step: 10, help: "No new layer is opened if margin level is below this." },
  { group: "Risk & lot", key: "MarginUsePct", label: "Margin use cap", type: "number", default: 60, unit: "% of free margin", min: 1, max: 100, step: 1, help: "Maximum margin a new order may use." },
  { group: "Daily & weekly limits", key: "DailyLossPct", label: "Daily loss limit", type: "number", default: 5, unit: "% of cycle capital", min: 0.5, max: 50, step: 0.5, help: "Reaching this loss closes everything and stops for the day." },
  { group: "Daily & weekly limits", key: "BasketMaxLossPct", label: "Basket max loss", type: "number", default: 4, unit: "% of today's capital", min: 0.5, max: 50, step: 0.5, help: "A basket is closed if its floating loss reaches this." },
  { group: "Daily & weekly limits", key: "DailyMaxTargetPct", label: "Daily profit stop", type: "number", default: 70, unit: "% (0 = off)", min: 0, max: 500, step: 1, help: "Profit for the day at which the EA closes and stops." },
  { group: "Daily & weekly limits", key: "WeeklyMaxLossPct", label: "Weekly loss limit", type: "number", default: 10, unit: "%", min: 1, max: 80, step: 0.5, help: "Reaching this closes everything until next week." },
  { group: "Schedule (Malaysia time)", key: "UseSchedule", label: "Use trading schedule", type: "bool", default: true, help: "Only look for entries inside the schedule." },
  { group: "Schedule (Malaysia time)", key: "TradeStartMY_H", label: "Start entries (hour)", type: "int", default: 7, unit: "h GMT+8", min: 0, max: 23, step: 1, help: "Hour the EA starts looking for entries." },
  { group: "Schedule (Malaysia time)", key: "StopEntryMY_H", label: "Stop new entries (hour)", type: "int", default: 3, unit: "h GMT+8", min: 0, max: 23, step: 1, help: "No new entries after this hour." },
  { group: "Schedule (Malaysia time)", key: "ForceCloseMY_H", label: "Force close (hour)", type: "int", default: 4, unit: "h GMT+8", min: 0, max: 23, step: 1, help: "All baskets are closed before rollover at this hour." },
];

export function validateEaParams(values: Record<string, unknown>): Record<string, string> {
  const e: Record<string, string> = {};
  for (const p of EA_PARAMS) {
    const v = values[p.key];
    if (p.type === "bool") { if (typeof v !== "boolean") e[p.key] = "Choose on or off"; continue; }
    if (typeof v !== "number" || !Number.isFinite(v)) { e[p.key] = "Enter a number"; continue; }
    if (p.type === "int" && !Number.isInteger(v)) { e[p.key] = "Whole number only"; continue; }
    if (p.min != null && v < p.min) e[p.key] = `Minimum ${p.min}`;
    else if (p.max != null && v > p.max) e[p.key] = `Maximum ${p.max}`;
  }
  for (const k of Object.keys(values)) if (!EA_PARAMS.some((p) => p.key === k)) e[k] = "Not a configurable parameter";
  return e;
}
