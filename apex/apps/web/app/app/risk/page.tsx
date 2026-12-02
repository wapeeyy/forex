import { ShieldAlert, Wallet } from "lucide-react";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { AccountPicker } from "@/components/modes/account-picker";
import { RiskSettingsForm } from "@/components/modes/risk-form";
import { SourceTag } from "@/components/dashboard/metric";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { RISK_KEYS, type RiskCheck } from "@/lib/risk";
import { createClient } from "@/lib/supabase/server";
import { loadAccounts } from "@/lib/trading/data";
import { ageLabel, freshness } from "@/lib/trading/metrics";

export const metadata = { title: "Risk" };

export default async function RiskPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const ctx = await requireUser("/app/risk");
  const { account: wanted } = await searchParams;
  const { accounts } = await loadAccounts(ctx.userId);
  const acc = accounts.find((a) => a.id === wanted) ?? accounts[0];
  if (!acc) return (<><PageHeader eyebrow="Risk" title="Risk management" /><EmptyState icon={Wallet} title="Add an MT5 account first" action={<Button asChild variant="outline"><Link href="/app/accounts">Add account</Link></Button>} /></>);

  const supabase = await createClient();
  const [{ data: prof }, { data: ev }] = await Promise.all([
    supabase.from("risk_profiles").select("risk_settings,admin_limits").eq("broker_account_id", acc.id).maybeSingle(),
    supabase.from("risk_evaluations").select("*").eq("broker_account_id", acc.id).maybeSingle(),
  ]);
  const settings = (prof?.risk_settings ?? {}) as Record<string, number>;
  const ceilings = (prof?.admin_limits ?? {}) as Record<string, number>;
  const now = Date.now();
  const fresh = freshness(acc.snapshot, now);
  // The engine runs on every heartbeat. If data is no longer fresh, its last verdict is not current → UNKNOWN.
  const decision: string = !ev ? "UNKNOWN" : fresh !== "fresh" ? "UNKNOWN" : ev.decision;
  const checks = (ev?.checks ?? []) as RiskCheck[];
  const tone = decision === "ALLOW" ? "positive" : decision === "BLOCK_NEW_ENTRIES" ? "negative" : "neutral";

  return (
    <>
      <PageHeader eyebrow="Risk" title="Risk management" description="Your limits per MT5 account. Admin ceilings always win. A breach blocks NEW entries (safe stop) — open positions, stop loss and take profit are never touched by the risk engine." />
      <AccountPicker accounts={accounts} selected={acc.id} basePath="/app/risk" />
      <section className="rounded-xl border border-border" data-risk-decision={decision}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-3"><ShieldAlert className="size-5" aria-hidden /><p className="font-medium">Risk status · {acc.label}</p></div>
          <div className="flex items-center gap-2">{acc.snapshot && <SourceTag source={acc.snapshot.source} />}<Badge variant={tone}>{decision.replaceAll("_", " ")}</Badge></div>
        </div>
        {(!acc.snapshot || fresh !== "fresh") && (
          <Alert tone="warning" className="m-5">
            {acc.snapshot ? `Data is ${fresh === "lost" ? "from a lost connection" : "stale"} (last update ${ageLabel(acc.snapshot.receivedAt, now)}).` : "No data received from this account."} Risk cannot be verified, so it is shown as UNKNOWN — not as zero.
          </Alert>
        )}
        {checks.length > 0 && fresh === "fresh" ? (
          <ul className="divide-y divide-border">
            {checks.map((c) => (
              <li key={c.key} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3" data-check={c.key} data-status={c.status}>
                <div className="min-w-0"><p className="text-sm">{RISK_KEYS.find((k) => k.key === c.key)?.label}</p>
                  <p className="text-xs text-subtle">{c.value == null ? "—" : c.value} / limit {c.limit} {c.unit} · {c.source}{c.note ? ` · ${c.note}` : ""}</p></div>
                <Badge variant={c.status === "ok" ? "positive" : c.status === "breach" ? "negative" : "neutral"}>{c.status}</Badge>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 pb-5 text-sm text-subtle">{Object.keys(settings).length + Object.keys(ceilings).length === 0 ? "No limits set yet." : "No current evaluation."}</p>}
        {ev?.evaluated_at && <p className="border-t border-border px-5 py-2.5 text-[11px] text-subtle">Last evaluated {ageLabel(ev.evaluated_at, now)} by the APEX risk engine{ev.safe_stop_command ? " · safe stop requested" : ""}.</p>}
      </section>
      <section className="mt-6 rounded-xl border border-border p-5 sm:p-7">
        <h2 className="mb-1 text-base font-semibold tracking-tight">Your limits</h2>
        <p className="mb-6 text-sm text-muted">Risk per trade needs symbol tick values the bridge does not send yet; it is enforced by the EA&apos;s own risk inputs and shown as unknown here.</p>
        <RiskSettingsForm accountId={acc.id} settings={settings} ceilings={ceilings} readOnly={ctx.profile.account_status !== "ACTIVE"} />
      </section>
    </>
  );
}
