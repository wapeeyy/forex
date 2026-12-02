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
