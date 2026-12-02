import Link from "next/link";
import { PageHeader } from "@/components/app/page-parts";
import { AccountPicker } from "@/components/modes/account-picker";
import { IndicatorWorkbench } from "@/components/modes/indicator-workbench";
import { PriceAlerts } from "@/components/modes/price-alerts";
import { Alert } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth";
import { TIMEFRAMES, loadAlerts, loadCandleSeries } from "@/lib/trading/candles";
import { loadAccounts } from "@/lib/trading/data";
import { ageLabel } from "@/lib/trading/metrics";
import { cn } from "@/lib/utils";

export const metadata = { title: "INDICATOR" };
export const dynamic = "force-dynamic";

const digitsOf = (vals: number[]) => Math.min(5, Math.max(2, ...vals.slice(-20).map((v) => (String(v).split(".")[1] ?? "").length)));

export default async function IndicatorPage({ searchParams }: { searchParams: Promise<{ account?: string; symbol?: string; tf?: string }> }) {
  const ctx = await requireUser("/app/indicator");
  const q = await searchParams;
  const { accounts, error } = await loadAccounts(ctx.userId);
  const acc = accounts.find((a) => a.id === q.account) ?? accounts[0];
  const series = acc ? await loadCandleSeries(acc.id, q.symbol, q.tf) : null;
  const alerts = acc ? await loadAlerts(acc.id) : [];
  const href = (p: { symbol?: string | null; tf?: string }) =>
    `/app/indicator?${new URLSearchParams({ account: acc?.id ?? "", symbol: p.symbol ?? series?.symbol ?? "", tf: p.tf ?? series?.timeframe ?? "M15" })}`;
  const chip = (active: boolean) => cn("shrink-0 rounded-lg border px-3 py-1.5 text-sm", active ? "border-border-strong bg-surface-2" : "border-border text-muted hover:text-foreground");

  return (
    <>
      <PageHeader eyebrow="Trading mode" title="INDICATOR" description="EMA, RSI, MACD, support/resistance and price alerts on live candles from your own MT5 terminal." />
      {error && <Alert tone="error" className="mb-6">Couldn&apos;t load your accounts.</Alert>}
      {!acc && <Alert tone="info">Add an MT5 account in <Link className="underline" href="/app/accounts">Accounts</Link> and connect the APEX Bridge to see live charts.</Alert>}
      {acc && <AccountPicker accounts={accounts} selected={acc.id} basePath="/app/indicator" />}
      {acc && series && !series.symbol && (
        <Alert tone="info" className="mb-6" data-no-candles>
          No prices from <strong>{acc.label}</strong> yet. Attach the APEX Bridge in MT5 and, optionally, list symbols in <code>InpChartSymbols</code> (e.g. <code>XAUUSD,EURUSD</code>). Charts appear within a minute.
        </Alert>
      )}
      {acc && series?.symbol && (
        <div className="grid gap-6">
          <nav aria-label="Symbol and timeframe" className="flex flex-wrap gap-2">
            {series.symbols.map((s) => <Link key={s} href={href({ symbol: s })} className={chip(s === series.symbol)} aria-current={s === series.symbol ? "page" : undefined}>{s}</Link>)}
            <span className="mx-1 w-px bg-border" aria-hidden />
            {TIMEFRAMES.map((t) => <Link key={t} href={href({ tf: t })} className={chip(t === series.timeframe)} aria-current={t === series.timeframe ? "page" : undefined}>{t}</Link>)}
          </nav>
          {series.candles.length < 30
            ? <Alert tone="info">Collecting {series.symbol} {series.timeframe} candles from your terminal ({series.candles.length} so far). Refresh in a minute.</Alert>
            : <IndicatorWorkbench candles={series.candles} symbol={series.symbol} timeframe={series.timeframe} updatedLabel={`updated ${ageLabel(series.updatedAt)}`} digits={digitsOf(series.candles.map((c) => c.c))} />}
          <PriceAlerts accountId={acc.id} symbol={series.symbol} alerts={alerts} />
        </div>
      )}
    </>
  );
}
