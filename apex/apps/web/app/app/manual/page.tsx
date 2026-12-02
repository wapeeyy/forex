import { PageHeader } from "@/components/app/page-parts";
import { AccountPicker } from "@/components/modes/account-picker";
import { NotAvailableButton } from "@/components/modes/not-available";
import { OrderTicket } from "@/components/modes/order-ticket";
import { PositionsList } from "@/components/dashboard/positions";
import { SourceTag } from "@/components/dashboard/metric";
import { Alert } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth";
import { loadAccounts } from "@/lib/trading/data";
import { freshness } from "@/lib/trading/metrics";

export const metadata = { title: "MANUAL" };

export default async function ManualPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const ctx = await requireUser("/app/manual");
  const { account: wanted } = await searchParams;
  const { accounts, error } = await loadAccounts(ctx.userId);
  const acc = accounts.find((a) => a.id === wanted) ?? accounts[0];
  const fresh = freshness(acc?.snapshot ?? null);
  return (
    <>
      <PageHeader eyebrow="Trading mode" title="MANUAL" description="Order ticket layout with validation and risk/reward. Manual execution stays disabled until the execution layer passes safety tests." />
      <Alert tone="warning" className="mb-6">Order execution is <strong>not enabled</strong>. Buttons marked “Belum tersedia” do nothing.</Alert>
      {error && <Alert tone="error" className="mb-6">Couldn&apos;t load your accounts.</Alert>}
      <AccountPicker accounts={accounts} selected={acc?.id} basePath="/app/manual" />
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <section className="rounded-xl border border-border p-5"><h2 className="mb-5 text-base font-semibold tracking-tight">New order</h2><OrderTicket /></section>
        <section className="min-w-0 rounded-xl border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
            <h2 className="text-base font-semibold tracking-tight">Open positions {acc && <span className="text-sm font-normal text-subtle">· {acc.label}</span>}</h2>
            {acc?.snapshot && <SourceTag source={acc.snapshot.source} />}
          </div>
          {!acc ? <p className="px-5 py-10 text-center text-sm text-subtle">Add an MT5 account to see positions.</p>
            : !acc.snapshot ? <p className="px-5 py-10 text-center text-sm text-subtle" data-disconnected>Not connected — no position data has been received for this account.</p>
            : <>
                {fresh !== "fresh" && <Alert tone="warning" className="m-4">Position data is {fresh === "lost" ? "from a lost connection" : "stale"}; it may not match your terminal.</Alert>}
                <PositionsList positions={acc.snapshot.positions} />
              </>}
          <div className="flex flex-wrap gap-2 border-t border-border p-4">
            <NotAvailableButton size="sm" variant="outline">Modify SL/TP</NotAvailableButton>
            <NotAvailableButton size="sm" variant="outline">Breakeven</NotAvailableButton>
            <NotAvailableButton size="sm" variant="outline">Partial close</NotAvailableButton>
            <NotAvailableButton size="sm" variant="danger">Close position</NotAvailableButton>
          </div>
        </section>
      </div>
    </>
  );
}
