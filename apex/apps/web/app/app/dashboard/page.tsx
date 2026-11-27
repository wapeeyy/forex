import Link from "next/link";
import { BarChart3, Bell, CheckCircle2, Wallet } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { markNotificationReadAction } from "@/lib/actions/app";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ verified?: string; password?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireUser();
  const supabase = await createClient();
  const [{ count: accounts }, { data: subs }, { data: notes }] = await Promise.all([
    supabase.from("broker_accounts").select("id", { count: "exact", head: true }).eq("user_id", ctx.userId),
    supabase.from("subscriptions").select("plan_name,status,expires_at").eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(1),
    supabase.from("notifications").select("id,title,message,created_at").eq("user_id", ctx.userId).eq("is_read", false).order("created_at", { ascending: false }).limit(5),
  ]);
  const sub = subs?.[0];
  const first = (ctx.profile.display_name || ctx.profile.full_name || "").split(" ")[0];

  const tiles = [
    { k: "Account status", v: ctx.profile.account_status.replace("_", " "), tone: ctx.profile.account_status === "ACTIVE" ? "text-positive" : "text-warning" },
    { k: "Email", v: ctx.profile.email_verified_at ? "Verified" : "Not verified" },
    { k: "Trading accounts", v: String(accounts ?? 0) },
    { k: "Subscription", v: sub ? `${sub.plan_name.replace("_", " ")} · ${sub.status}` : "None" },
  ];

  return (
    <>
      {sp.verified && <Alert tone="success" className="mb-6">Email verified — your account is active.</Alert>}
      {sp.password === "updated" && <Alert tone="success" className="mb-6">Password updated. Other sessions were signed out.</Alert>}
      <PageHeader eyebrow="Dashboard" title={first ? `Welcome, ${first}.` : "Welcome."} description="Your APEX account at a glance. All figures below come from your account record — nothing is simulated." />

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.k} className="bg-background p-4 sm:p-5">
            <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{t.k}</p>
            <p className={`mt-2 text-base font-medium capitalize sm:text-lg ${t.tone ?? ""}`}>{t.v.toLowerCase()}</p>
          </div>
        ))}
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <EmptyState icon={BarChart3} title="Trading dashboard arrives in Phase 3"
          action={<Button asChild variant="outline"><Link href="/app/accounts"><Wallet /> Add a trading account</Link></Button>}>
          Balance, equity, P/L and positions will appear here once an MT5 account is connected through the APEX Bridge. APEX never shows invented trading figures.
        </EmptyState>
        <section className="rounded-xl border border-border">
          <h2 className="flex items-center gap-2 border-b border-border px-5 py-4 text-sm font-semibold"><Bell className="size-4" aria-hidden /> Notifications</h2>
          {notes?.length ? (
            <ul>
              {notes.map((n) => (
                <li key={n.id} className="flex items-start justify-between gap-3 border-b border-border px-5 py-4 last:border-b-0">
                  <div className="min-w-0"><p className="text-sm font-medium">{n.title}</p><p className="mt-1 text-xs text-muted">{n.message}</p></div>
                  <form action={markNotificationReadAction}><input type="hidden" name="id" value={n.id} />
                    <Button size="sm" variant="ghost" aria-label="Mark as read"><CheckCircle2 /></Button></form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-10 text-center text-sm text-subtle">You&apos;re all caught up.</p>
          )}
        </section>
      </div>
    </>
  );
}
