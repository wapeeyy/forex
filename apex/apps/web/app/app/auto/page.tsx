import Link from "next/link";
import { Bot, Wallet } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { AccountPicker } from "@/components/modes/account-picker";
import { EaConfigForm } from "@/components/modes/ea-config-form";
import { EaControls } from "@/components/modes/ea-controls";
import { SourceTag } from "@/components/dashboard/metric";
import { StatusBadge } from "@/components/site/status-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { OWNER_EA } from "@/lib/ea-catalog";
import { flagEnabled, loadAccounts, loadCommands } from "@/lib/trading/data";
import { ageLabel, freshness, snapshotDisplayState } from "@/lib/trading/metrics";

export const metadata = { title: "AUTO" };

export default async function AutoPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const ctx = await requireUser("/app/auto");
  const { account: wanted } = await searchParams;
  const { accounts, error } = await loadAccounts(ctx.userId);
  const acc = accounts.find((a) => a.id === wanted) ?? accounts[0];
  const now = Date.now();
  const [commands, closeAllEnabled] = acc ? await Promise.all([loadCommands(acc.id), flagEnabled("position_commands")]) : [[], false];

  return (
    <>
      <PageHeader eyebrow="Trading mode" title="AUTO" description={`${OWNER_EA.name} v${OWNER_EA.version} · ${OWNER_EA.symbol} · MT5 magic ${OWNER_EA.magic}. The strategy runs inside your MT5 terminal; APEX monitors it.`} />
      {error && <Alert tone="error" className="mb-6">Couldn&apos;t load your accounts. Refresh to try again.</Alert>}
      {!error && !acc ? (
        <EmptyState icon={Wallet} title="Add an MT5 account first" action={<Button asChild variant="outline"><Link href="/app/accounts">Add account</Link></Button>}>
          AUTO needs a registered MT5 account to show EA status.
        </EmptyState>
      ) : acc ? (
        <>
          <AccountPicker accounts={accounts} selected={acc.id} basePath="/app/auto" />
          <section className="rounded-xl border border-border" data-ea-status>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div className="flex items-center gap-3"><Bot className="size-5" aria-hidden /><div><p className="font-medium">EA status · {acc.label}</p><p className="text-xs text-subtle">{acc.brokerName} · <span className="num">{acc.login}</span></p></div></div>
              <div className="flex items-center gap-2">{acc.snapshot && <SourceTag source={acc.snapshot.source} />}<StatusBadge state={snapshotDisplayState(acc.snapshot, now)} /></div>
            </div>
            <dl className="grid grid-cols-2 gap-px bg-border lg:grid-cols-5">
              {[
                ["Last heartbeat", acc.snapshot ? ageLabel(acc.snapshot.receivedAt, now) : "never"],
                ["Terminal → broker", acc.snapshot?.brokerConnected == null ? "unknown" : acc.snapshot.brokerConnected ? "connected" : "disconnected"],
                ["Data", { fresh: "fresh", stale: "stale", lost: "connection lost", none: "no data received" }[freshness(acc.snapshot, now)]],
                ["Entries (terminal flag)", acc.snapshot?.entriesAllowed == null ? "unknown" : acc.snapshot.entriesAllowed ? "allowed" : "blocked"],
                ["EA hook", acc.snapshot?.hookActive ? "reporting" : "not installed"],
              ].map(([k, v]) => <div key={k} className="bg-background p-4"><dt className="text-[11px] uppercase tracking-[0.14em] text-subtle">{k}</dt><dd className="mt-1.5 text-sm">{v}</dd></div>)}
            </dl>
            {!acc.snapshot && <p className="border-t border-border px-5 py-3 text-xs text-subtle">Status stays UNKNOWN until the APEX Bridge sends a heartbeat. It is never assumed from a button press.</p>}
          </section>
          <section className="mt-6 rounded-xl border border-border p-5 sm:p-7">
            <h2 className="text-base font-semibold tracking-tight">EA controls</h2>
            <EaControls account={acc} userActive={ctx.profile.account_status === "ACTIVE"} commands={commands} closeAllEnabled={closeAllEnabled} />
          </section>
          <section className="mt-6 rounded-xl border border-border p-5 sm:p-7">
            <h2 className="mb-6 text-base font-semibold tracking-tight">Configuration</h2>
            <EaConfigForm />
          </section>
        </>
      ) : null}
    </>
  );
}
