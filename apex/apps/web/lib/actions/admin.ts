"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/auth";

/**
 * Admin actions call SECURITY DEFINER database functions that re-check the caller's
 * role (admin/owner hierarchy) and write the audit log. The UI checks are convenience only.
 */
export async function setAccountStatusAction(fd: FormData): Promise<void> {
  await requireAdmin();
  const userId = String(fd.get("userId"));
  const status = String(fd.get("status"));
  if (!["ACTIVE", "SUSPENDED", "DISABLED"].includes(status)) return;
  const supabase = await createClient();
  await supabase.rpc("admin_set_account_status", { _user: userId, _status: status, _reason: String(fd.get("reason") ?? "") || null });
  revalidatePath(`/admin/users/${userId}`);
  revalidatePath("/admin/users");
}

export async function setAdminRoleAction(fd: FormData): Promise<void> {
  const ctx = await requireAdmin();
  if (!ctx.isOwner) return;
  const userId = String(fd.get("userId"));
  const supabase = await createClient();
  await supabase.rpc("owner_set_admin", { _user: userId, _grant: fd.get("grant") === "true" });
  revalidatePath(`/admin/users/${userId}`);
}
