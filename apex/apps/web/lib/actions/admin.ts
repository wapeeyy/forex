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

export async function setRiskLimitsAction(fd: FormData): Promise<void> {
  await requireAdmin();
  const { validateRisk, RISK_KEYS } = await import("@/lib/risk");
  const values = Object.fromEntries(RISK_KEYS.map((k) => [k.key, String(fd.get(k.key) ?? "")]));
  const { errors, parsed } = validateRisk(values);
  if (Object.keys(errors).length) return;
  const supabase = await createClient();
  await supabase.rpc("admin_set_risk_limits", { _account: String(fd.get("accountId")), _limits: parsed });
  revalidatePath(`/admin/users/${String(fd.get("userId"))}`);
}

export interface WorkerTokenState { token?: string; error?: string }

export async function createWorkerAction(_: WorkerTokenState, fd: FormData): Promise<WorkerTokenState> {
  await requireAdmin();
  const name = String(fd.get("name") ?? "").trim(), region = String(fd.get("region") ?? "").trim();
  const capacity = Number(fd.get("capacity"));
  if (!/^[a-z0-9-]{3,40}$/.test(name)) return { error: "Name: 3–40 lowercase letters, digits or dashes." };
  if (region.length < 2 || region.length > 40) return { error: "Region is required." };
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) return { error: "Capacity must be 1–100 terminals." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_create_worker", { _name: name, _region: region, _os: String(fd.get("os") ?? "sim"), _capacity: capacity });
  if (error) return { error: error.code === "23505" ? "A worker with that name exists." : "Could not create worker." };
  revalidatePath("/admin/workers");
  return { token: data as string };
}

export async function setWorkerStatusAction(fd: FormData): Promise<void> {
  await requireAdmin();
  const supabase = await createClient();
  await supabase.rpc("admin_set_worker_status", { _worker: String(fd.get("workerId")), _status: String(fd.get("status")) });
  revalidatePath("/admin/workers");
}

export async function assignAccountAction(fd: FormData): Promise<void> {
  await requireAdmin();
  const supabase = await createClient();
  await supabase.rpc("admin_assign_account", { _account: String(fd.get("accountId")), _worker: String(fd.get("workerId")) });
  revalidatePath("/admin/workers");
}

export async function reviewIbAction(fd: FormData): Promise<void> {
  await requireAdmin();
  const supabase = await createClient();
  await supabase.rpc("admin_review_ib", { _id: String(fd.get("id")), _approve: fd.get("approve") === "true", _note: String(fd.get("note") ?? "") || null });
  revalidatePath("/admin/billing");
}
