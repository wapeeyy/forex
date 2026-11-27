import type { Metadata } from "next";
import { AppShell } from "@/components/app/app-shell";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdmin();   // server-side role check (database), not a hidden menu
  return (
    <AppShell user={{ name: ctx.profile.display_name || ctx.profile.full_name || ctx.email, email: ctx.email, roleLabel: ctx.isOwner ? "Owner" : "Admin", isAdmin: true }}>
      {children}
    </AppShell>
  );
}
