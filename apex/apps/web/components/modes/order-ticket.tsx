"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tradeAction, type TradeState } from "@/lib/actions/manual";
import { LOT_MIN, LOT_STEP, riskReward, validateTicket, type Ticket } from "@/lib/manual";
import { newIdempotencyKey } from "@/lib/trading/commands";
import { cn } from "@/lib/utils";

const DEFAULT_SYMBOLS = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"];
const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));
const opt = (s: string) => (s.trim() === "" ? null : Number(s));

/**
 * Market order ticket. Review → Confirm sends ONE request (idempotency key per review) to the customer's own terminal;
 * the order is only "done" when the terminal reports the broker result. A stop loss is mandatory.
 */
export function OrderTicket({ accountId, enabled, maxLot, symbols }: { accountId?: string; enabled: boolean; maxLot: number; symbols?: string[] }) {
  const list = symbols?.length ? symbols : DEFAULT_SYMBOLS;
  const router = useRouter();
  const [f, setF] = useState({ symbol: list[0], side: "BUY" as "BUY" | "SELL", lots: "0.01", entry: "", sl: "", tp: "" });
  const [touched, setTouched] = useState(false);
  const [review, setReview] = useState<string | null>(null);   // idempotency key while reviewing
  const [state, action, pending] = useActionState<TradeState, FormData>(tradeAction, {});
  const t: Ticket = { symbol: f.symbol, side: f.side, lots: num(f.lots), entry: num(f.entry), sl: opt(f.sl), tp: opt(f.tp) };
  const errors = { ...validateTicket(t, maxLot), ...(t.sl == null ? { sl: "A stop loss is required" } : {}) };
  const valid = !Object.keys(errors).length;
  const rr = valid ? riskReward(t) : null;
  const show = (k: keyof Ticket) => touched && errors[k];
  useEffect(() => { if (state.ok) { setReview(null); router.refresh(); } }, [state, router]);

  return (
    <form action={action} noValidate onSubmit={(e) => { if (!review) { e.preventDefault(); setTouched(true); if (valid && enabled) setReview(newIdempotencyKey()); } }} className="grid gap-5" data-order-ticket>
      <input type="hidden" name="type" value="OPEN_MARKET" /><input type="hidden" name="account" value={accountId ?? ""} />
      <input type="hidden" name="idempotencyKey" value={review ?? ""} /><input type="hidden" name="symbol" value={f.symbol} />
      <input type="hidden" name="side" value={f.side} /><input type="hidden" name="volume" value={f.lots} />
      <input type="hidden" name="sl" value={f.sl} /><input type="hidden" name="tp" value={f.tp} />
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Side">
        {(["BUY", "SELL"] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={f.side === s} onClick={() => { setF({ ...f, side: s }); setReview(null); }}
            className={cn("h-11 rounded-md border text-sm font-semibold tracking-wider", f.side === s ? (s === "BUY" ? "border-positive/60 bg-positive/10 text-positive" : "border-negative/60 bg-negative/10 text-negative") : "border-border-strong text-muted")}>{s}</button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2"><Label htmlFor="m-symbol">Symbol</Label>
          <select id="m-symbol" value={f.symbol} onChange={(e) => { setF({ ...f, symbol: e.target.value }); setReview(null); }} className="h-11 rounded-md border border-border-strong bg-background px-3 text-[15px]">
            {list.map((s) => <option key={s}>{s}</option>)}</select></div>
        {([["lots", "Lot size", `Min ${LOT_MIN}, step ${LOT_STEP}, your max ${maxLot}`], ["entry", "Current price (reference)", "Used to check SL/TP sides and R:R. The order fills at market."], ["sl", "Stop loss", "Required"], ["tp", "Take profit", "Optional"]] as const).map(([k, label, hint]) => (
          <div key={k} className="grid gap-2"><Label htmlFor={`m-${k}`}>{label}</Label>
            <Input id={`m-${k}`} inputMode="decimal" value={f[k]} aria-invalid={!!show(k)} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setReview(null); }} />
            {show(k) ? <p className="text-xs text-negative" role="alert">{errors[k]}</p> : <p className="text-xs text-subtle">{hint}</p>}</div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border">
        <div className="bg-background p-3"><p className="text-[11px] uppercase tracking-[0.14em] text-subtle">Risk : reward</p><p className="num mt-1 text-lg" data-rr>{rr == null ? "—" : `1 : ${rr}`}</p></div>
        <div className="bg-background p-3"><p className="text-[11px] uppercase tracking-[0.14em] text-subtle">Stop loss set</p><p className={cn("mt-1 text-sm", t.sl == null && "text-warning")}>{t.sl == null ? "No — required" : "Yes"}</p></div>
      </div>
      {!enabled && <Alert tone="warning">MANUAL is off for this account. Turn it on in the settings below to send orders.</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="info">{state.message}</Alert>}
      {review && (
        <Alert tone="warning">
          <span data-review>Confirm: <strong>{f.side} {Number(f.lots).toFixed(2)} {f.symbol}</strong> at market · SL {f.sl}{f.tp ? ` · TP ${f.tp}` : ""}. This sends a real order to your MT5 terminal.</span>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {review
          ? <>
              <Button type="submit" variant={f.side === "BUY" ? "primary" : "danger"} disabled={pending} aria-busy={pending}>Confirm {f.side}</Button>
              <Button type="button" variant="outline" onClick={() => setReview(null)}>Cancel</Button>
            </>
          : <Button type="submit" variant="outline" disabled={!enabled}>Review {f.side} order</Button>}
      </div>
    </form>
  );
}
