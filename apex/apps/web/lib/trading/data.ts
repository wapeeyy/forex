import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AccountSnapshot, AccountView, ActivityItem, EaCommand } from "./types";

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

/** Phase 5: latest bridge snapshot per account (RLS: own accounts only). */
async function attachSnapshots(accounts: AccountView[]): Promise<void> {
  if (!accounts.length) return;
  const supabase = await createClient();
  const { data } = await supabase.from("account_state").select("*").in("broker_account_id", accounts.map((a) => a.id));
  const byId = new Map((data ?? []).map((r) => [r.broker_account_id as string, r]));
  for (const a of accounts) {
    const r = byId.get(a.id);
    if (r) a.snapshot = toSnapshot(r);
  }
}

const n = (v: unknown): number => (v == null ? Number.NaN : Number(v));
const nn = (v: unknown): number | null => (v == null ? null : Number(v));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toSnapshot(r: any): AccountSnapshot {
  return {
    source: r.source === "bridge" ? "bridge" : "simulator",
    receivedAt: r.received_at, terminalTime: r.terminal_time ?? null,
    terminalConnected: r.terminal_connected, brokerConnected: r.broker_connected, tradeAllowed: r.trade_allowed,
    eaState: r.ea_state ?? null, currency: r.currency,
    balance: n(r.balance), equity: n(r.equity), margin: n(r.margin), freeMargin: n(r.free_margin),
    marginLevel: nn(r.margin_level), dayPl: nn(r.day_pl),
    positions: Array.isArray(r.positions) ? r.positions : [],
    hookActive: r.hook_active ?? null, entriesAllowed: r.entries_allowed ?? null, peakEquity: nn(r.peak_equity),
  };
}

export async function loadActivity(userId: string): Promise<ActivityItem[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("id,title,message,created_at,notification_type")
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(8);
  return (data ?? []).map((n) => ({ id: n.id, title: n.title, message: n.message, at: n.created_at, kind: n.notification_type }));
}

export async function loadCommands(accountId: string, limit = 10): Promise<EaCommand[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("ea_commands")
    .select("id,seq,type,status,requested_by,requested_at,expires_at,acknowledged_at,completed_at,confirmed_state,result_message,error_code")
    .eq("broker_account_id", accountId).order("seq", { ascending: false }).limit(limit);
  return (data ?? []) as EaCommand[];
}

export async function flagEnabled(key: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("platform_flags").select("enabled").eq("key", key).maybeSingle();
  return data?.enabled === true;
}
