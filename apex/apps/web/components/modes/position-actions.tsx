"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tradeAction, type TradeState } from "@/lib/actions/manual";
import { newIdempotencyKey } from "@/lib/trading/commands";

export interface PositionRef { ticket: string; symbol: string; side: "BUY" | "SELL"; volume: number; sl: number | null; tp: number | null }
type Kind = "CLOSE_POSITION" | "PARTIAL" | "MODIFY_SLTP";

/** Close, partial close or change SL/TP of one position. Review → Confirm; the terminal reports the broker result. */
export function PositionActions({ accountId, positions, enabled }: { accountId: string; positions: PositionRef[]; enabled: boolean }) {
  const router = useRouter();
  const [ticket, setTicket] = useState(positions[0]?.ticket ?? "");
  const [kind, setKind] = useState<Kind>("MODIFY_SLTP");
  const pos = positions.find((p) => p.ticket === ticket);
  const [v, setV] = useState({ volume: "", sl: pos?.sl ? String(pos.sl) : "", tp: pos?.tp ? String(pos.tp) : "" });
  const [review, setReview] = useState<string | null>(null);
  const [state, action, pending] = useActionState<TradeState, FormData>(tradeAction, {});
  useEffect(() => { if (state.ok) { setReview(null); router.refresh(); } }, [state, router]);
  if (!positions.length || !pos) return null;
  const type = kind === "MODIFY_SLTP" ? "MODIFY_SLTP" : "CLOSE_POSITION";
  const err = kind === "MODIFY_SLTP" && !(Number(v.sl) > 0) ? "A stop loss is required"
    : kind === "PARTIAL" && !(Number(v.volume) > 0 && Number(v.volume) < pos.volume) ? `Between 0.01 and ${(pos.volume - 0.01).toFixed(2)}` : null;
  const summary = kind === "CLOSE_POSITION" ? `Close ${pos.side} ${pos.volume.toFixed(2)} ${pos.symbol} (#${pos.ticket}) at market`
    : kind === "PARTIAL" ? `Close ${Number(v.volume).toFixed(2)} of ${pos.volume.toFixed(2)} ${pos.symbol} (#${pos.ticket}) at market`
    : `Set SL ${v.sl}${v.tp ? ` · TP ${v.tp}` : " · no TP"} on #${pos.ticket}`;

  return (
    <form action={action} noValidate onSubmit={(e) => { if (!review) { e.preventDefault(); if (!err && enabled) setReview(newIdempotencyKey()); } }} className="grid gap-4 border-t border-border p-4" data-position-actions>
      <input type="hidden" name="type" value={type} /><input type="hidden" name="account" value={accountId} />
      <input type="hidden" name="idempotencyKey" value={review ?? ""} /><input type="hidden" name="ticket" value={pos.ticket} />
      <input type="hidden" name="volume" value={kind === "PARTIAL" ? v.volume : ""} />
      <input type="hidden" name="sl" value={v.sl} /><input type="hidden" name="tp" value={v.tp} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="grid gap-2"><Label htmlFor="pa-ticket">Position</Label>
          <select id="pa-ticket" value={ticket} onChange={(e) => { const p = positions.find((x) => x.ticket === e.target.value); setTicket(e.target.value); setV({ volume: "", sl: p?.sl ? String(p.sl) : "", tp: p?.tp ? String(p.tp) : "" }); setReview(null); }}
            className="h-11 rounded-md border border-border-strong bg-background px-3 text-[15px]">
            {positions.map((p) => <option key={p.ticket} value={p.ticket}>#{p.ticket} {p.side} {p.volume.toFixed(2)} {p.symbol}</option>)}</select></div>
        <div className="grid gap-2"><Label htmlFor="pa-kind">Action</Label>
          <select id="pa-kind" value={kind} onChange={(e) => { setKind(e.target.value as Kind); setReview(null); }} className="h-11 rounded-md border border-border-strong bg-background px-3 text-[15px]">
            <option value="MODIFY_SLTP">Modify SL / TP</option><option value="PARTIAL">Partial close</option><option value="CLOSE_POSITION">Close position</option></select></div>
        {kind === "PARTIAL" && <div className="grid gap-2"><Label htmlFor="pa-volume">Lots to close</Label><Input id="pa-volume" inputMode="decimal" value={v.volume} onChange={(e) => { setV({ ...v, volume: e.target.value }); setReview(null); }} /></div>}
        {kind === "MODIFY_SLTP" && <>
          <div className="grid gap-2"><Label htmlFor="pa-sl">Stop loss</Label><Input id="pa-sl" inputMode="decimal" value={v.sl} onChange={(e) => { setV({ ...v, sl: e.target.value }); setReview(null); }} /></div>
          <div className="grid gap-2 sm:col-start-3"><Label htmlFor="pa-tp">Take profit (optional)</Label><Input id="pa-tp" inputMode="decimal" value={v.tp} onChange={(e) => { setV({ ...v, tp: e.target.value }); setReview(null); }} /></div>
        </>}
      </div>
      {err && <p className="text-xs text-negative" role="alert">{err}</p>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="info">{state.message}</Alert>}
      {review && <Alert tone="warning"><span data-review>Confirm: <strong>{summary}</strong>. This is sent to your MT5 terminal.</span></Alert>}
      <div className="flex flex-wrap gap-2">
        {review
          ? <><Button type="submit" variant={type === "CLOSE_POSITION" ? "danger" : "primary"} disabled={pending} aria-busy={pending}>Confirm</Button><Button type="button" variant="outline" onClick={() => setReview(null)}>Cancel</Button></>
          : <Button type="submit" variant="outline" disabled={!enabled || !!err}>Review</Button>}
      </div>
    </form>
  );
}
