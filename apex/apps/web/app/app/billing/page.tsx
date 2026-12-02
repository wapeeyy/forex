import { CreditCard } from "lucide-react";
import { PageHeader } from "@/components/app/page-parts";
import { IbForm } from "@/components/app/ib-form";
import { NotAvailableButton } from "@/components/modes/not-available";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Subscription" };
const fmt = (minor: number | null, cur: string | null) => minor == null || !cur ? "Not set by owner yet" : `${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${cur}`;

export default async function BillingPage() {
  const ctx = await requireUser("/app/billing");
  const supabase = await createClient();
  const [{ data: plans }, { data: subs }, { data: tx }, { data: ib }, { data: enforce }] = await Promise.all([
    supabase.from("subscription_plans").select("code,name,price_minor,currency,period_days,requires_ib,is_available").order("code"),
    supabase.from("subscriptions").select("id,plan_name,status,starts_at,expires_at").eq("user_id", ctx.userId).order("created_at", { ascending: false }),
    supabase.from("billing_transactions").select("plan_code,amount_minor,currency,status,occurred_at,provider").eq("user_id", ctx.userId).order("occurred_at", { ascending: false }).limit(10),
    supabase.from("ib_verifications").select("id,broker_name,status,submitted_at,review_note").eq("user_id", ctx.userId).order("submitted_at", { ascending: false }),
    supabase.from("platform_flags").select("enabled").eq("key", "enforce_subscriptions").maybeSingle(),
  ]);
  const live = (subs ?? []).find((s) => ["ACTIVE", "TRIALING", "PAST_DUE"].includes(s.status) && (!s.expires_at || Date.parse(s.expires_at) > Date.now()));
  const ibStatus = ib?.[0]?.status as string | undefined;
  return (
    <>
      <PageHeader eyebrow="Account" title="Subscription" description="Plans, status and IB eligibility. Payments are not live — no card or bank details are collected." />
      <Alert tone="info" className="mb-6">Prices, discount and refund terms are decided by the platform owner and are not published yet. {enforce?.enabled ? "A subscription is currently required for EA commands." : "Subscriptions are not enforced yet."}</Alert>
      <section className="rounded-xl border border-border p-5 sm:p-7" data-subscription={live?.status ?? "NONE"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3"><CreditCard className="size-5" aria-hidden /><h2 className="text-base font-semibold">Current plan</h2></div>
          <Badge variant={live?.status === "ACTIVE" ? "positive" : live?.status === "PAST_DUE" ? "warning" : "neutral"}>{live ? `${live.plan_name.replace("_", " ")} · ${live.status.replace("_", " ")}` : "No active subscription"}</Badge>
        </div>
        {live?.expires_at && <p className="mt-2 text-sm text-muted">Renews or ends on {new Date(live.expires_at).toISOString().slice(0, 10)}.</p>}
        {live?.status === "PAST_DUE" && <Alert tone="warning" className="mt-4">Your last payment failed. Access continues until the period ends.</Alert>}
      </section>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {(plans ?? []).map((p) => (
          <section key={p.code} className="flex flex-col rounded-xl border border-border p-5 sm:p-7" data-plan={p.code}>
            <div className="flex items-center justify-between"><h3 className="font-semibold">{p.name}</h3>{p.requires_ib && <Badge variant="accent">IB verified only</Badge>}</div>
            <p className="mt-4 text-2xl font-semibold tracking-tight">{fmt(p.price_minor, p.currency)}</p>
            <p className="text-xs text-subtle">per {p.period_days} days</p>
            <div className="mt-6"><NotAvailableButton variant="outline">Subscribe</NotAvailableButton></div>
          </section>
        ))}
      </div>
      <section className="mt-6 rounded-xl border border-border p-5 sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">IB eligibility</h2>{ibStatus && <Badge variant={ibStatus === "VERIFIED" ? "positive" : ibStatus === "REJECTED" ? "negative" : "warning"}>{ibStatus}</Badge>}</div>
        <p className="mb-4 text-sm text-muted">The IB plan is available only after an administrator verifies that your trading account is registered under the APEX partner code. Having an account at the broker is not enough.</p>
        {ibStatus === "PENDING" ? <p className="text-sm text-subtle">Your request is waiting for review.</p> : ibStatus === "VERIFIED" ? <p className="text-sm text-positive">Verified.</p>
          : <IbForm disabled={ctx.profile.account_status !== "ACTIVE"} />}
        {ib?.[0]?.review_note && <p className="mt-3 text-xs text-subtle">Reviewer note: {ib[0].review_note}</p>}
      </section>
      <section className="mt-6 rounded-xl border border-border">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold">Transactions</h2>
        {(tx ?? []).length === 0 ? <p className="px-5 py-8 text-center text-sm text-subtle">No transactions.</p> : (
          <ul className="divide-y divide-border">{(tx ?? []).map((t, i) => (
            <li key={i} className="flex justify-between gap-2 px-5 py-3 text-sm"><span>{t.plan_code} · {new Date(t.occurred_at).toISOString().slice(0, 10)} {t.provider === "mock" && <Badge className="ml-1">sandbox</Badge>}</span>
              <span className={t.status === "FAILED" ? "text-negative" : ""}>{fmt(t.amount_minor, t.currency)} · {t.status}</span></li>))}</ul>
        )}
      </section>
    </>
  );
}
