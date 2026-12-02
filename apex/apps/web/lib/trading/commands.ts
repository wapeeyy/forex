import type { CommandStatus } from "./types";

/** User-facing meaning of each state. Only CONFIRMED means the strategy EA itself acknowledged applying it. */
export const COMMAND_STATUS: Record<CommandStatus, { label: string; tone: "neutral" | "info" | "positive" | "negative" | "warning"; final: boolean }> = {
  PENDING: { label: "Requested — waiting for terminal", tone: "neutral", final: false },
  ACKNOWLEDGED: { label: "Received by terminal — waiting for EA", tone: "info", final: false },
  EXECUTING: { label: "Received by terminal — executing", tone: "info", final: false },
  CONFIRMED: { label: "Confirmed by EA", tone: "positive", final: true },
  FAILED: { label: "Failed", tone: "negative", final: true },
  EXPIRED: { label: "Expired — not executed", tone: "warning", final: true },
};

export const COMMAND_HELP = {
  START: "Allow the EA to open new entries.",
  RESUME: "Allow new entries again after a pause.",
  PAUSE: "No new entries. Existing positions keep their stop loss, take profit and EA management.",
  SAFE_STOP: "Stop new entries until START. Protective management of open positions stays active. Positions are NOT closed.",
  CLOSE_ALL: "Separate command: close every position of this EA (magic 888444) on this account.",
} as const;

export const newIdempotencyKey = () =>
  `ui-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)}`;
