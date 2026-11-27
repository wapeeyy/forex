/**
 * APEX display-state rules.
 *
 * The UI must NEVER show an EA as RUNNING just because a user pressed START.
 * RUNNING is only displayed when the execution agent has reported that state
 * in a heartbeat that is still fresh. Anything else degrades to UNKNOWN or
 * DISCONNECTED. This module is the single place that decision is made.
 */

export type ReportedEaState = "RUNNING" | "PAUSED" | "STOPPED" | "ERROR";
export type DisplayEaState = ReportedEaState | "DISCONNECTED" | "UNKNOWN";

export interface AgentHeartbeat {
  /** State reported by the MT5 agent / APEX Bridge. */
  reportedState: ReportedEaState | null;
  /** ISO timestamp of the last heartbeat received by the backend. */
  lastHeartbeatAt: string | null;
  /** Terminal reports a live connection to the broker trade server. */
  brokerConnected: boolean | null;
}

/** Heartbeat older than this is considered stale. EA sync interval is ~3 s. */
export const HEARTBEAT_STALE_MS = 15_000;
/** Heartbeat older than this means the worker is treated as disconnected. */
export const HEARTBEAT_LOST_MS = 60_000;

export function deriveDisplayState(hb: AgentHeartbeat | null, now: number = Date.now()): DisplayEaState {
  if (!hb || !hb.lastHeartbeatAt || !hb.reportedState) return "UNKNOWN";
  const ts = Date.parse(hb.lastHeartbeatAt);
  if (Number.isNaN(ts)) return "UNKNOWN";
  const age = now - ts;
  if (age < -5_000) return "UNKNOWN"; // clock skew / forged future timestamp
  if (age > HEARTBEAT_LOST_MS) return "DISCONNECTED";
  if (age > HEARTBEAT_STALE_MS) return "UNKNOWN";
  if (hb.brokerConnected === false) return "DISCONNECTED";
  if (hb.brokerConnected === null && hb.reportedState === "RUNNING") return "UNKNOWN";
  return hb.reportedState;
}

export const displayStateTone: Record<DisplayEaState, "positive" | "warning" | "neutral" | "negative"> = {
  RUNNING: "positive",
  PAUSED: "warning",
  STOPPED: "neutral",
  ERROR: "negative",
  DISCONNECTED: "negative",
  UNKNOWN: "neutral",
};
