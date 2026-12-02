/**
 * DEMO DATA — illustrative only. Every value here has source "demo" and must be
 * rendered with <DemoLabel />. Demo snapshots never produce a RUNNING EA badge.
 */
import { demoEquityCurve } from "@/lib/demo";
import type { AccountView, ActivityItem } from "./types";

export function demoAccounts(now = Date.now()): AccountView[] {
  const at = new Date(now).toISOString();
  return [{
    id: "demo-1", label: "Demo · Gold scalper", brokerName: "Demo Broker", login: "00000000", server: "Demo-Server", accountType: "DEMO",
    snapshot: {
      source: "demo", receivedAt: at, terminalTime: at, terminalConnected: true, brokerConnected: true, tradeAllowed: true, eaState: "RUNNING",
      currency: "USD", balance: 10000, equity: 10184.6, margin: 412.3, freeMargin: 9772.3, marginLevel: null, dayPl: 184.6,
      positions: [
        { ticket: "D-1001", symbol: "XAUUSD", side: "BUY", volume: 0.05, openPrice: 2651.2, currentPrice: 2658.9, sl: 2640.0, tp: 2672.0, profit: 38.5, magic: 888444, openedAt: at },
        { ticket: "D-1002", symbol: "XAUUSD", side: "BUY", volume: 0.07, openPrice: 2648.1, currentPrice: 2658.9, sl: 2640.0, tp: 2672.0, profit: 75.6, magic: 888444, openedAt: at },
        { ticket: "D-1003", symbol: "XAUUSD", side: "SELL", volume: 0.03, openPrice: 2662.4, currentPrice: 2658.9, sl: 2675.0, tp: 2645.0, profit: 10.5, magic: 888444, openedAt: at },
      ],
    },
  }];
}

export const demoCurve = () => demoEquityCurve(48, 11);

export function demoActivity(now = Date.now()): ActivityItem[] {
  const t = (m: number) => new Date(now - m * 60_000).toISOString();
  return [
    { id: "a1", kind: "TRADE", title: "Position opened (demo)", message: "BUY 0.07 XAUUSD @ 2648.10", at: t(42) },
    { id: "a2", kind: "EA", title: "EA paused (demo)", message: "Confirmed by EA (demo)", at: t(95) },
    { id: "a3", kind: "TRADE", title: "Take profit (demo)", message: "SELL 0.05 XAUUSD +52.40", at: t(180) },
  ];
}
