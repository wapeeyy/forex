import "server-only";
import { createClient } from "@/lib/supabase/server";

export const TIMEFRAMES = ["M5", "M15", "H1", "H4"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];
export interface Candle { t: number; o: number; h: number; l: number; c: number }
export interface CandleSeries { symbols: string[]; symbol: string | null; timeframe: Timeframe; candles: Candle[]; updatedAt: string | null }
export interface PriceAlert { id: string; symbol: string; direction: "ABOVE" | "BELOW"; price: number; note: string | null; active: boolean; triggeredAt: string | null; triggeredPrice: number | null }

/** Real candles sent by the account's own MT5 terminal (RLS: own accounts only). Empty when the bridge has sent none. */
export async function loadCandleSeries(accountId: string, wantSymbol?: string, wantTf?: string): Promise<CandleSeries> {
  const timeframe = (TIMEFRAMES as readonly string[]).includes(wantTf ?? "") ? (wantTf as Timeframe) : "M15";
  const supabase = await createClient();
  const { data: syms } = await supabase.from("market_candles").select("symbol").eq("broker_account_id", accountId).eq("timeframe", "H4")
    .gte("t", new Date(Date.now() - 30 * 864e5).toISOString()).limit(2000);
  const symbols = [...new Set((syms ?? []).map((r) => r.symbol as string))].sort();
  const symbol = symbols.find((s) => s === wantSymbol) ?? symbols.find((s) => s.toUpperCase() === (wantSymbol ?? "").toUpperCase()) ?? symbols[0] ?? null;
  if (!symbol) return { symbols, symbol: null, timeframe, candles: [], updatedAt: null };
  const { data } = await supabase.from("market_candles").select("t,o,h,l,c,received_at")
    .eq("broker_account_id", accountId).eq("symbol", symbol).eq("timeframe", timeframe).order("t", { ascending: false }).limit(200);
  const rows = (data ?? []).reverse();
  const updatedAt = rows.reduce<string | null>((m, r) => (!m || r.received_at > m ? r.received_at : m), null);
  return { symbols, symbol, timeframe, updatedAt, candles: rows.map((r) => ({ t: Date.parse(r.t), o: +r.o, h: +r.h, l: +r.l, c: +r.c })) };
}

export async function loadAlerts(accountId: string): Promise<PriceAlert[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("price_alerts").select("id,symbol,direction,price,note,active,triggered_at,triggered_price")
    .eq("broker_account_id", accountId).order("created_at", { ascending: false }).limit(50);
  return (data ?? []).map((a) => ({ id: a.id, symbol: a.symbol, direction: a.direction, price: +a.price, note: a.note, active: a.active,
    triggeredAt: a.triggered_at, triggeredPrice: a.triggered_price == null ? null : +a.triggered_price }));
}
