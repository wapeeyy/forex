import type { ReportedEaState } from "@/lib/status";

/** Where a number came from. Only "bridge" is real broker data. */
export type DataSource = "bridge" | "simulator" | "demo";

export interface Position {
  ticket: string;
  symbol: string;
  side: "BUY" | "SELL";
  volume: number;
  openPrice: number;
  currentPrice: number | null;
  sl: number | null;
  tp: number | null;
  profit: number;
  magic: number | null;
  openedAt: string | null;
}

export interface AccountSnapshot {
  source: DataSource;
  receivedAt: string;          // when the backend received it (ISO)
  terminalTime: string | null; // terminal clock (ISO), informational
  terminalConnected: boolean | null;
  brokerConnected: boolean | null;
  tradeAllowed: boolean | null;
  eaState: ReportedEaState | null;
  currency: string;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number | null;
  dayPl: number | null;
  positions: Position[];
  hookActive?: boolean | null;      // strategy-EA hook alive (Phase 6)
  entriesAllowed?: boolean | null;  // entry flag read back from the terminal
  peakEquity?: number | null;
}

export interface AccountView {
  id: string;
  label: string;
  brokerName: string;
  login: string;
  server: string;
  accountType: "DEMO" | "LIVE";
  snapshot: AccountSnapshot | null;   // null = no data has ever been received
}

export interface ActivityItem { id: string; title: string; message: string; at: string; kind: string }

export type CommandStatus = "PENDING" | "ACKNOWLEDGED" | "EXECUTING" | "CONFIRMED" | "FAILED" | "EXPIRED";
export interface EaCommand {
  id: string; seq: number; type: "START" | "PAUSE" | "RESUME" | "SAFE_STOP" | "CLOSE_ALL" | "OPEN_MARKET" | "CLOSE_POSITION" | "MODIFY_SLTP"; status: CommandStatus;
  requested_by: string; requested_at: string; expires_at: string; acknowledged_at: string | null; completed_at: string | null;
  confirmed_state: string | null; result_message: string | null; error_code: string | null;
}
