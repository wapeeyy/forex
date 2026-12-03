import { ShieldCheck, Wallet } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { AddBrokerAccountForm, BrokerAccountRow, type BrokerAccount } from "@/components/app/forms";
import { BridgeConnect } from "@/components/app/bridge-connect";
import { HostingPanel, type Hosting, type Template } from "@/components/app/hosting-panel";
import { freshness } from "@/lib/trading/metrics";
import { Alert } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Trading accounts" };

export default async function AccountsPage() {
  const ctx = await requireUser("/app/accounts");
  const supabase = await createClient();
  const { data, error } = await supabase.from("broker_accounts")
    .select("id,broker_name,account_label,account_number_reference,account_type,server_name,platform,connection_status,created_at")
    .eq("user_id", ctx.userId).order("created_at");
  const restricted = ctx.profile.account_status !== "ACTIVE";
  const ids = (data ?? []).map((a) => a.id);
  const [{ data: tokens }, { data: states }, { data: hostRows }, { data: tplRows }] = await Promise.all([
    supabase.from("bridge_tokens").select("broker_account_id,token_prefix,last_used_at").in("broker_account_id", ids).is("revoked_at", null),
    supabase.from("account_state").select("broker_account_id,received_at,broker_connected").in("broker_account_id", ids),
    supabase.from("hosting_requests").select("broker_account_id,status,message,template_id,server_name").in("broker_account_id", ids),
    supabase.from("broker_templates").select("id,name,servers,note").eq("active", true).order("id"),
  ]);
  const templates = ((tplRows ?? []) as Template[]).sort((a, b) => (a.id === "OTHER" ? 1 : b.id === "OTHER" ? -1 : a.name.localeCompare(b.name)));
  // Connection badge is derived from the age of the last heartbeat — a stored "CONNECTED" is never trusted on its own.
  const accounts = ((data ?? []) as BrokerAccount[]).map((a) => {
    const st = states?.find((s) => s.broker_account_id === a.id);
    const f = st ? freshness({ receivedAt: st.received_at } as never) : "none";
    const derived = !st ? "NOT_CONNECTED" : f === "fresh" ? (st.broker_connected ? "CONNECTED" : "DISCONNECTED") : f === "stale" ? "STALE" : "DISCONNECTED";
    return { ...a, connection_status: derived };
  });

  return (
    <>
      <PageHeader eyebrow="MT5" title="Trading accounts" description="Add your MT5 account, then either let APEX host MT5 and the EA for you (no VPS needed) or connect the APEX Bridge from your own MT5." />
      <Alert tone="info" className="mb-6">
        <span className="inline-flex items-center gap-1.5 font-medium"><ShieldCheck className="size-3.5" aria-hidden /> Your MT5 password stays private.</span>{" "}
        With your own MT5, APEX never asks for it. With <strong>Host on APEX</strong>, it is encrypted on your device and only the APEX MT5 server can read it.
      </Alert>
      {error && <Alert tone="error" className="mb-6">Couldn&apos;t load your accounts. Refresh to try again.</Alert>}

      {accounts.length ? (
        <ul className="rounded-xl border border-border">{accounts.map((a) => {
          const t = tokens?.find((x) => x.broker_account_id === a.id);
          return <BrokerAccountRow key={a.id} account={a} readOnly={restricted}
            bridge={<>
              <HostingPanel accountId={a.id} login={a.account_number_reference} server={a.server_name} templates={templates} disabled={restricted}
                hosting={(hostRows?.find((h) => h.broker_account_id === a.id) as Hosting | undefined) ?? null} />
              <BridgeConnect accountId={a.id} activePrefix={t?.token_prefix ?? null} lastUsed={t?.last_used_at ?? null} disabled={restricted} />
            </>} />;
        })}</ul>
      ) : (
        <EmptyState icon={Wallet} title="No trading accounts yet">Add your first MT5 account below. Demo accounts are recommended while APEX is in development.</EmptyState>
      )}

      <section className="mt-8 rounded-xl border border-border p-5 sm:p-7">
        <h2 className="mb-6 text-base font-semibold tracking-tight">Add MT5 account</h2>
        {restricted && <Alert tone="warning" className="mb-5">Your account is restricted, so new trading accounts can&apos;t be added.</Alert>}
        <AddBrokerAccountForm disabled={restricted} />
      </section>
    </>
  );
}
