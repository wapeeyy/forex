import { Radio } from "lucide-react";
import { StatusBadge } from "@/components/site/status-badge";
import { Alert } from "@/components/ui/alert";
import { ageLabel, freshness, money, signed, snapshotDisplayState, snapshotStats } from "@/lib/trading/metrics";
import type { AccountView } from "@/lib/trading/types";
import { Metric, SourceTag } from "./metric";
import { PositionsList } from "./positions";

/** One trading account. With no snapshot it shows an empty state — never zeros that look real. */
export function AccountPanel({ account, now = Date.now() }: { account: AccountView; now?: number }) {
  const s = account.snapshot;
  const state = snapshotDisplayState(s, now);
  const fresh = freshness(s, now);
  return (
    <section className="overflow-hidden rounded-xl border border-border" data-account={account.id} data-source={s?.source ?? "none"} data-display-state={state}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{account.label}</h3>
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider ${account.accountType === "LIVE" ? "border-accent/50 text-[#ff6b75]" : "border-border-strong text-muted"}`}>{account.accountType}</span>
          </div>
          <p className="mt-0.5 truncate text-xs text-subtle">{account.brokerName} · <span className="num">{account.login}</span> · {account.server}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {s && <SourceTag source={s.source} />}
          <span className="text-xs text-subtle">EA</span>
          <StatusBadge state={state} />
        </div>
      </header>

      {!s ? (
        <div className="flex flex-col items-center px-6 py-10 text-center">
          <Radio className="size-5 text-muted" aria-hidden />
          <p className="mt-3 text-sm font-medium">Waiting for first heartbeat</p>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-subtle">No data has been received from this MT5 account yet. Balance, equity and positions appear only after the APEX Bridge reports them.</p>
        </div>
      ) : (
        <>
          {fresh !== "fresh" && s.source !== "demo" && (
            <Alert tone={fresh === "lost" ? "error" : "warning"} className="m-4 mb-0 sm:m-5 sm:mb-0">
              {fresh === "lost" ? "Connection lost" : "Data is stale"} — last update {ageLabel(s.receivedAt, now)}. Figures below may be out of date; EA status is not assumed.
            </Alert>
          )}
          <AccountMetrics account={account} />
          <div className="border-t border-border">
            <p className="px-4 pt-4 text-xs font-medium uppercase tracking-[0.12em] text-subtle sm:px-5">Open positions</p>
            <PositionsList positions={s.positions} />
          </div>
          <p className="border-t border-border px-4 py-2.5 text-[11px] text-subtle sm:px-5">
            Source: {s.source === "bridge" ? "APEX Bridge (MT5 terminal)" : s.source === "simulator" ? "bridge simulator" : "demo data"} · received {ageLabel(s.receivedAt, now)}
            {s.brokerConnected === false && " · broker disconnected"}
          </p>
        </>
      )}
    </section>
  );
}

export function AccountMetrics({ account }: { account: AccountView }) {
  const s = account.snapshot!;
  const st = snapshotStats(s);
  const c = s.currency;
  return (
    <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
      <Metric label="Balance" value={money(s.balance, c)} />
      <Metric label="Equity" value={money(s.equity, c)} />
      <Metric label="Margin" value={money(s.margin, c)} hint={st.marginLevel != null ? `Level ${st.marginLevel.toFixed(0)}%` : "No margin used"} />
      <Metric label="Free margin" value={money(s.freeMargin, c)} />
      <Metric label="Floating P/L" value={signed(st.floatingPl)} tone={st.floatingPl > 0 ? "pos" : st.floatingPl < 0 ? "neg" : undefined} />
      <Metric label="Today P/L" value={signed(s.dayPl)} tone={(s.dayPl ?? 0) > 0 ? "pos" : (s.dayPl ?? 0) < 0 ? "neg" : undefined} hint={s.dayPl == null ? "Not reported" : undefined} />
      <Metric label="Open positions" value={String(st.openPositions)} hint={`${st.winning} winning · ${st.losing} losing`} />
      <Metric label="Exposure" value={`${st.totalLots.toFixed(2)} lots`} hint={`Buy ${st.buyLots.toFixed(2)} · Sell ${st.sellLots.toFixed(2)}`} />
    </div>
  );
}
