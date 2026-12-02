import { PageHeader } from "@/components/app/page-parts";
import { PositionsList } from "@/components/dashboard/positions";
import { SourceTag } from "@/components/dashboard/metric";
import { AccountPicker } from "@/components/modes/account-picker";
import { ManualSettings } from "@/components/modes/manual-settings";
import { OrderTicket } from "@/components/modes/order-ticket";
import { PositionActions } from "@/components/modes/position-actions";
import { Alert } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { flagEnabled, loadAccounts, loadCommands } from "@/lib/trading/data";
import { freshness } from "@/lib/trading/metrics";

export const metadata = { title: "MANUAL" };
export const dynamic = "force-dynamic";

const TRADE = new Set(["OPEN_MARKET", "CLOSE_POSITION", "MODIFY_SLTP"]);
const STATUS: Record<string, string> = {
  PENDING: "Sent — waiting for terminal", ACKNOWLEDGED: "Received by terminal", EXECUTING: "Executing at broker",
  CONFIRMED: "Done (broker confirmed)", FAILED: "Failed", EXPIRED: "Expired — not executed",
};

export default async function ManualPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const ctx = await requireUser("/app/manual");
  const { account: wanted } = await searchParams;
  const { accounts, error } = await loadAccounts(ctx.userId);
  const acc = accounts.find((a) => a.id === wanted) ?? accounts[0];
  const fresh = freshness(acc?.snapshot ?? null);
  const supabase = await createClient();
  const [platformOn, settingsRes, symRes, cmds] = await Promise.all([
    flagEnabled("manual_trading"),
    acc ? supabase.from("manual_trading_settings").select("enabled,max_lot").eq("broker_account_id", acc.id).maybeSingle() : Promise.resolve({ data: null }),
    acc ? supabase.from("market_candles").select("symbol").eq("broker_account_id", acc.id).eq("timeframe", "H4").gte("t", new Date(Date.now() - 30 * 864e5).toISOString()).limit(2000) : Promise.resolve({ data: [] }),
    acc ? loadCommands(acc.id, 30) : Promise.resolve([]),
  ]);
  const settings = settingsRes.data as { enabled: boolean; max_lot: number } | null;
  const enabled = platformOn && !!settings?.enabled && fresh === "fresh";
  const maxLot = settings ? Number(settings.max_lot) : 0.01;
  const symbols = [...new Set([...((symRes.data ?? []) as { symbol: string }[]).map((r) => r.symbol), ...(acc?.snapshot?.positions ?? []).map((p) => p.symbol)])].sort();
  const history = cmds.filter((c) => TRADE.has(c.type)).slice(0, 10);

  return (
    <>
      <PageHeader eyebrow="Trading mode" title="MANUAL" description="Market orders, close and SL/TP changes — executed by your own MT5 terminal and confirmed with the broker's result." />
      {error && <Alert tone="error" className="mb-6">Couldn&apos;t load your accounts.</Alert>}
      <AccountPicker accounts={accounts} selected={acc?.id} basePath="/app/manual" />
      {acc && fresh !== "fresh" && <Alert tone="warning" className="mb-6">Your terminal isn&apos;t reporting right now — orders can&apos;t be sent until the APEX Bridge is connected.</Alert>}
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <section className="rounded-xl border border-border p-5"><h2 className="mb-5 text-base font-semibold tracking-tight">New market order</h2>
          <OrderTicket accountId={acc?.id} enabled={enabled} maxLot={maxLot} symbols={symbols} /></section>
        <section className="min-w-0 rounded-xl border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
            <h2 className="text-base font-semibold tracking-tight">Open positions {acc && <span className="text-sm font-normal text-subtle">· {acc.label}</span>}</h2>
            {acc?.snapshot && <SourceTag source={acc.snapshot.source} />}
          </div>
          {!acc ? <p className="px-5 py-10 text-center text-sm text-subtle">Add an MT5 account to see positions.</p>
            : !acc.snapshot ? <p className="px-5 py-10 text-center text-sm text-subtle" data-disconnected>Not connected — no position data has been received for this account.</p>
            : <>
                <PositionsList positions={acc.snapshot.positions} />
                <PositionActions accountId={acc.id} enabled={enabled} positions={acc.snapshot.positions.map((p) => ({ ticket: String(p.ticket), symbol: p.symbol, side: p.side, volume: p.volume, sl: p.sl, tp: p.tp }))} />
              </>}
        </section>
      </div>
      {history.length > 0 && (
        <section className="mt-6 rounded-xl border border-border" data-trade-history>
          <h2 className="border-b border-border px-5 py-4 text-base font-semibold tracking-tight">Recent MANUAL requests</h2>
          <ul className="divide-y divide-border text-sm">
            {history.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3" data-trade-status={c.status}>
                <span><span className="num text-xs text-subtle">#{c.seq}</span> {c.type.replace("_", " ")} {c.result_message && <span className="text-muted">· {c.result_message}</span>}</span>
                <span className={c.status === "CONFIRMED" ? "text-positive" : c.status === "FAILED" || c.status === "EXPIRED" ? "text-negative" : "text-muted"}>{STATUS[c.status] ?? c.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {acc && <div className="mt-6"><ManualSettings accountId={acc.id} login={acc.login} enabled={!!settings?.enabled} maxLot={maxLot} platformOn={platformOn} /></div>}
    </>
  );
}
