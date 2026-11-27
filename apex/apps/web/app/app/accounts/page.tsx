import { ShieldCheck, Wallet } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { AddBrokerAccountForm, BrokerAccountRow, type BrokerAccount } from "@/components/app/forms";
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
  const accounts = (data ?? []) as BrokerAccount[];

  return (
    <>
      <PageHeader eyebrow="MT5" title="Trading accounts" description="Register the MT5 accounts you want APEX to manage. This stores account details only — connection to the terminal comes with the APEX Bridge in a later phase." />
      <Alert tone="info" className="mb-6">
        <span className="inline-flex items-center gap-1.5 font-medium"><ShieldCheck className="size-3.5" aria-hidden /> APEX never asks for your MT5 password.</span>{" "}
        Only the login number and server are stored, so we can match the account when the bridge connects.
      </Alert>
      {error && <Alert tone="error" className="mb-6">Couldn&apos;t load your accounts. Refresh to try again.</Alert>}

      {accounts.length ? (
        <ul className="rounded-xl border border-border">{accounts.map((a) => <BrokerAccountRow key={a.id} account={a} readOnly={restricted} />)}</ul>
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
