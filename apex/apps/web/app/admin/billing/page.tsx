import { PageHeader } from "@/components/app/page-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { requireAdmin } from "@/lib/auth";
import { reviewIbAction } from "@/lib/actions/admin";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Billing & IB" };

export default async function AdminBilling() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: plans }, { data: ib }, { data: events }, { data: flags }] = await Promise.all([
    supabase.from("subscription_plans").select("*").order("code"),
    supabase.from("ib_verifications").select("*").order("submitted_at", { ascending: false }).limit(50),
    supabase.from("payment_events").select("*").order("id", { ascending: false }).limit(20),
    supabase.from("platform_flags").select("key,enabled"),
  ]);
  return (
    <>
      <PageHeader eyebrow="Administration" title="Billing & IB" description="Plans stay unavailable until the owner sets a price. Payment provider: sandbox mock only." />
      <section className="rounded-xl border border-border">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold">Plans</h2>
        <ul className="divide-y divide-border">{(plans ?? []).map((p) => (
          <li key={p.code} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"><span>{p.name} <span className="text-xs text-subtle">({p.code})</span></span>
            <span>{p.price_minor == null ? "Price: owner decision pending" : `${p.price_minor / 100} ${p.currency}`} · <Badge variant={p.is_available ? "positive" : "neutral"}>{p.is_available ? "available" : "unavailable"}</Badge></span></li>))}</ul>
        <p className="border-t border-border px-5 py-3 text-xs text-subtle">Owner sets prices with <code className="num">owner_set_plan</code>. Flags: {(flags ?? []).map((f) => `${f.key}=${f.enabled ? "on" : "off"}`).join(" · ")}</p>
      </section>
      <section className="mt-6 rounded-xl border border-border">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold">IB verification requests</h2>
        {(ib ?? []).length === 0 ? <p className="px-5 py-8 text-center text-sm text-subtle">No requests.</p> : (
          <ul className="divide-y divide-border">{(ib ?? []).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm" data-ib={r.status}>
              <span>{r.broker_name} · <span className="num">{r.account_number_reference}</span> <span className="text-xs text-subtle">· {new Date(r.submitted_at).toISOString().slice(0, 10)}</span></span>
              {r.status === "PENDING" ? (
                <span className="flex gap-2">
                  <ConfirmDialog trigger={<Button size="sm" variant="outline">Verify</Button>} tone="primary" title="Verify IB status?" confirmLabel="Verify"
                    description="Confirm you checked this MT5 login in the broker's partner portal under the APEX IB code." hidden={{ id: r.id, approve: "true" }} action={reviewIbAction} />
                  <ConfirmDialog trigger={<Button size="sm" variant="ghost">Reject</Button>} title="Reject IB request?" confirmLabel="Reject"
                    description="The customer can submit a new request." hidden={{ id: r.id, approve: "false" }} action={reviewIbAction} />
                </span>
              ) : <Badge variant={r.status === "VERIFIED" ? "positive" : "negative"}>{r.status}</Badge>}
            </li>))}</ul>
        )}
      </section>
      <section className="mt-6 rounded-xl border border-border">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold">Payment events (sandbox)</h2>
        {(events ?? []).length === 0 ? <p className="px-5 py-8 text-center text-sm text-subtle">No events.</p> : (
          <ul className="divide-y divide-border">{(events ?? []).map((e) => (
            <li key={e.id} className="flex flex-wrap justify-between gap-2 px-5 py-2.5 text-xs"><span className="num">{e.event_id} · {e.event_type}</span><span>{e.result}{e.detail ? ` · ${e.detail}` : ""}</span></li>))}</ul>
        )}
      </section>
    </>
  );
}
