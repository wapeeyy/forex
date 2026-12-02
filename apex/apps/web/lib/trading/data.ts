import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AccountView, ActivityItem } from "./types";

/**
 * Loads the signed-in user's trading accounts with their latest snapshot (RLS-scoped).
 * `snapshot` is null when nothing has ever been received — callers must show an empty state.
 */
export async function loadAccounts(userId: string): Promise<{ accounts: AccountView[]; error: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("broker_accounts")
    .select("id,account_label,broker_name,account_number_reference,server_name,account_type")
    .eq("user_id", userId).order("created_at");
  if (error) return { accounts: [], error: true };
  const accounts: AccountView[] = (data ?? []).map((a) => ({
    id: a.id, label: a.account_label, brokerName: a.broker_name, login: a.account_number_reference,
    server: a.server_name, accountType: a.account_type, snapshot: null,
  }));
  await attachSnapshots(accounts);
  return { accounts, error: false };
}

/** Phase 3: no snapshot source exists yet. Replaced by the bridge reader in Phase 5. */
async function attachSnapshots(_accounts: AccountView[]): Promise<void> {}

export async function loadActivity(userId: string): Promise<ActivityItem[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("id,title,message,created_at,notification_type")
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(8);
  return (data ?? []).map((n) => ({ id: n.id, title: n.title, message: n.message, at: n.created_at, kind: n.notification_type }));
}
