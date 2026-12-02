import Link from "next/link";
import { FlaskConical, Radio, Wallet } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { AccountPanel } from "@/components/dashboard/account-panel";
import { ActivityFeed } from "@/components/dashboard/activity";
import { SystemStatus, type SystemCheck } from "@/components/dashboard/system-status";
import { DemoLabel } from "@/components/site/demo-label";
import { Sparkline } from "@/components/site/sparkline";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { markNotificationReadAction } from "@/lib/actions/app";
import { loadAccounts, loadActivity } from "@/lib/trading/data";
import { demoAccounts, demoActivity, demoCurve } from "@/lib/trading/demo";
import { freshness } from "@/lib/trading/metrics";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ verified?: string; password?: string; view?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireUser();
  const demo = sp.view === "demo";
  const now = Date.now();
  const first = (ctx.profile.display_name || ctx.profile.full_name || "").split(" ")[0];

  const { accounts, error } = demo ? { accounts: demoAccounts(now), error: false } : await loadAccounts(ctx.userId);
  const activity = demo ? demoActivity(now) : await loadActivity(ctx.userId);
  const withData = accounts.filter((a) => a.snapshot);
  const freshCount = withData.filter((a) => freshness(a.snapshot, now) === "fresh").length;

  const checks: SystemCheck[] = [
    { name: "Account", state: ctx.profile.account_status === "ACTIVE" ? "ok" : "down", detail: ctx.profile.account_status.replace("_", " ").toLowerCase() },
    { name: "APEX services", state: error ? "down" : "ok", detail: error ? "Could not load your data" : "Database reachable" },
    { name: "MT5 bridge", state: demo ? "idle" : withData.length === 0 ? "idle" : freshCount === withData.length ? "ok" : "down",
      detail: demo ? "Demo preview" : withData.length === 0 ? "No heartbeat received yet" : `${freshCount}/${withData.length} account(s) reporting` },
    { name: "Live trading", state: "idle", detail: "Disabled on this platform" },
  ];

  return (
    <>
      {sp.verified && <Alert tone="success" className="mb-6">Email verified — your account is active.</Alert>}
      {sp.password === "updated" && <Alert tone="success" className="mb-6">Password updated. Other sessions were signed out.</Alert>}
      <PageHeader
        eyebrow="Dashboard"
        title={first ? `Welcome, ${first}.` : "Welcome."}
        description={demo ? "You are looking at a demo preview. None of these numbers come from a broker." : "Live view of your connected MT5 accounts. Numbers appear only when the APEX Bridge reports them."}
        actions={
          <nav aria-label="Dashboard view" className="inline-flex rounded-lg border border-border p-1 text-sm">
            <Link href="/app/dashboard" aria-current={!demo ? "page" : undefined} className={cn("rounded-md px-3 py-1.5", !demo ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground")}>Live</Link>
            <Link href="/app/dashboard?view=demo" aria-current={demo ? "page" : undefined} className={cn("rounded-md px-3 py-1.5", demo ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground")}>Demo preview</Link>
          </nav>
        }
      />

      {demo && (
        <div role="note" data-demo-banner className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning/[0.07] px-4 py-3 text-sm text-warning">
          <FlaskConical className="size-4" aria-hidden /> <strong className="font-semibold">Demo data — not live.</strong> Simulated values to preview the layout. No broker is connected.
        </div>
      )}

      <SystemStatus checks={checks} />

      <div className="mt-8 grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="grid min-w-0 gap-6">
          {error && <Alert tone="error">Couldn&apos;t load your trading accounts. Refresh to try again.</Alert>}
          {!error && accounts.length === 0 && (
            <EmptyState icon={Wallet} title="No trading accounts yet"
              action={<div className="flex flex-wrap justify-center gap-2"><Button asChild variant="outline"><Link href="/app/accounts">Add an MT5 account</Link></Button><Button asChild variant="ghost"><Link href="/app/dashboard?view=demo">See demo preview</Link></Button></div>}>
              Register an MT5 account to start. Balance, equity and positions show up once the APEX Bridge connects.
            </EmptyState>
          )}
          {accounts.map((a) => <AccountPanel key={a.id} account={a} now={now} />)}
          {demo && (
            <section className="rounded-xl border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5"><h2 className="text-sm font-semibold">Equity (demo)</h2><DemoLabel /></div>
              <div className="px-2 py-4"><Sparkline data={demoCurve()} className="h-40 w-full" /></div>
            </section>
          )}
          {!demo && accounts.length > 0 && withData.length === 0 && (
            <EmptyState icon={Radio} title="No live data yet">
              Equity history, win rate and drawdown need data from the APEX Bridge. Nothing is estimated in the meantime.
            </EmptyState>
          )}
        </div>
        <aside className="min-w-0">
          <section className="rounded-xl border border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5"><h2 className="text-sm font-semibold">Activity</h2>{demo && <DemoLabel />}</div>
            <ActivityFeed items={activity} now={now} action={demo ? undefined : (id) => (
              <form action={markNotificationReadAction}><input type="hidden" name="id" value={id} /><Button size="sm" variant="ghost" aria-label="Mark as read">✓</Button></form>
            )} />
          </section>
        </aside>
      </div>
    </>
  );
}
