import type { Metadata } from "next";
import { AppShell } from "@/components/app/app-shell";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireUser();
  const roleLabel = ctx.isOwner ? "Owner" : ctx.roles.includes("admin") ? "Admin" : "Customer";
  const banner = ctx.profile.account_status === "SUSPENDED" ? (
    <div role="alert" className="border-b border-warning/30 bg-warning/10 px-4 py-3 text-center text-[13px] text-warning">
      Your account is suspended. You can view your data, but trading features and account changes are disabled.
    </div>
  ) : null;
  return (
    <AppShell user={{ name: ctx.profile.display_name || ctx.profile.full_name || ctx.email, email: ctx.email, roleLabel, isAdmin: ctx.isAdmin }} banner={banner}>
      {children}
    </AppShell>
  );
}
