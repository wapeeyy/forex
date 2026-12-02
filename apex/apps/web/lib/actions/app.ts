"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { hasErrors, validateBrokerAccount, validateProfile } from "@/lib/validation";
import type { FormState } from "./state";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const validTz = (tz: string) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } };

function dbMessage(code?: string): string {
  switch (code) {
    case "23505": return "You've already added this MT5 account.";
    case "42501": return "Your account can't make this change right now.";
    case "23514": return "One of the values is outside the permitted range.";
    default: return "Something went wrong. Please try again.";
  }
}

export async function updateProfileAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireUser("/app/profile");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted — changes are disabled while it is suspended." };
  const input = { fullName: str(fd, "fullName"), displayName: str(fd, "displayName"), phone: str(fd, "phone"),
    country: str(fd, "country").toUpperCase(), timezone: str(fd, "timezone"), avatarUrl: str(fd, "avatarUrl") };
  const fieldErrors = validateProfile(input, validTz);
  if (hasErrors(fieldErrors)) return { fieldErrors, values: input };
  const supabase = await createClient();
  // Only permitted columns are sent; the database grants UPDATE on exactly these columns.
  const { error } = await supabase.from("profiles").update({
    full_name: input.fullName, display_name: input.displayName || null, phone_number: input.phone || null,
    country: input.country || null, timezone: input.timezone, avatar_url: input.avatarUrl || null,
  }).eq("id", ctx.userId);
  if (error) return { error: dbMessage(error.code), values: input };
  revalidatePath("/app", "layout");
  return { ok: true, message: "Profile saved." };
}

export async function createBrokerAccountAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireUser("/app/accounts");
  const input = { brokerName: str(fd, "brokerName"), label: str(fd, "label"), number: str(fd, "number"), type: str(fd, "type"), server: str(fd, "server") };
  const fieldErrors = validateBrokerAccount(input, true);
  if (hasErrors(fieldErrors)) return { fieldErrors, values: input };
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted — you can't add trading accounts.", values: input };
  const supabase = await createClient();
  const { error } = await supabase.from("broker_accounts").insert({
    user_id: ctx.userId, broker_name: input.brokerName, account_label: input.label,
    account_number_reference: input.number, account_type: input.type, server_name: input.server, platform: "MT5",
  });
  if (error) return { error: dbMessage(error.code), values: input };
  revalidatePath("/app/accounts");
  return { ok: true, message: "Account added. Status: NOT CONNECTED until the MT5 bridge is linked (future phase)." };
}

export async function updateBrokerAccountAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireUser("/app/accounts");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted — changes are disabled while it is suspended." };
  const id = str(fd, "id");
  const input = { brokerName: str(fd, "brokerName"), label: str(fd, "label"), number: "", type: str(fd, "type"), server: str(fd, "server") };
  const fieldErrors = validateBrokerAccount(input, false);
  if (hasErrors(fieldErrors)) return { fieldErrors, values: input };
  const supabase = await createClient();
  const { data, error } = await supabase.from("broker_accounts")
    .update({ broker_name: input.brokerName, account_label: input.label, account_type: input.type, server_name: input.server })
    .eq("id", id).eq("user_id", ctx.userId).select("id");
  if (error) return { error: dbMessage(error.code), values: input };
  if (!data?.length) return { error: "Account not found." };
  revalidatePath("/app/accounts");
  return { ok: true, message: "Account updated." };
}

export async function deleteBrokerAccountAction(fd: FormData): Promise<void> {
  const ctx = await requireUser("/app/accounts");
  if (ctx.profile.account_status !== "ACTIVE") return;   // SUSPENDED = read-only (also enforced by RLS)
  const supabase = await createClient();
  await supabase.from("broker_accounts").delete().eq("id", str(fd, "id")).eq("user_id", ctx.userId);
  revalidatePath("/app/accounts");
}

export async function markNotificationReadAction(fd: FormData): Promise<void> {
  const ctx = await requireUser("/app/dashboard");
  const supabase = await createClient();
  await supabase.from("notifications").update({ is_read: true }).eq("id", str(fd, "id")).eq("user_id", ctx.userId);
  revalidatePath("/app/dashboard");
}

export interface TokenState { token?: string; error?: string }

/** Creates (rotates) the bridge token for one of the user's accounts. The plain token is shown once. */
export async function createBridgeTokenAction(_: TokenState, fd: FormData): Promise<TokenState> {
  const ctx = await requireUser("/app/accounts");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_bridge_token", { _account: str(fd, "id") });
  if (error || typeof data !== "string") return { error: "Could not create a bridge token." };
  revalidatePath("/app/accounts");
  return { token: data };
}

export async function revokeBridgeTokenAction(fd: FormData): Promise<void> {
  await requireUser("/app/accounts");
  const supabase = await createClient();
  await supabase.rpc("revoke_bridge_token", { _account: str(fd, "id") });
  revalidatePath("/app/accounts");
}

export interface CommandState { ok?: boolean; message?: string; error?: string; commandId?: string }

/**
 * Requests an EA command. Success means REQUESTED only — the terminal must confirm it.
 * The idempotency key is generated once per dialog in the browser, so double-clicks or retries never create a second command.
 */
export async function requestCommandAction(_: CommandState, fd: FormData): Promise<CommandState> {
  const ctx = await requireUser("/app/auto");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted — commands are disabled." };
  const type = str(fd, "type");
  if (!["START", "PAUSE", "RESUME", "SAFE_STOP", "CLOSE_ALL"].includes(type)) return { error: "Unknown command." };
  const key = str(fd, "idempotencyKey");
  if (!/^[A-Za-z0-9:_-]{8,80}$/.test(key)) return { error: "Missing request key — reload the page." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_ea_command", {
    _account: str(fd, "accountId"), _type: type, _idempotency_key: key, _confirm: str(fd, "confirm") || null, _ttl_sec: 60,
  });
  if (error) {
    const msg = error.message.includes("typed confirmation") ? "The confirmation text does not match."
      : error.message.includes("not enabled") ? "This command is not enabled by the platform owner."
      : error.code === "54000" ? "Too many open commands — wait for the terminal to process them."
      : error.message.includes("subscription") ? "An active subscription is required for EA commands."
      : "The command could not be requested.";
    return { error: msg };
  }
  // Refresh happens on the client after the action settles (see ea-controls.tsx) — revalidating here can leave the form stuck pending.
  return { ok: true, commandId: (data as { id: string }).id, message: "Requested. Waiting for the terminal to confirm — nothing has changed yet." };
}

export async function saveRiskSettingsAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireUser("/app/risk");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted — risk settings are read-only." };
  const { validateRisk, RISK_KEYS } = await import("@/lib/risk");
  const values = Object.fromEntries(RISK_KEYS.map((k) => [k.key, str(fd, k.key)]));
  const ceilings = JSON.parse(str(fd, "ceilings") || "{}");
  const { errors, parsed } = validateRisk(values, ceilings);
  if (Object.keys(errors).length) return { fieldErrors: errors, values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("customer_set_risk_settings", { _account: str(fd, "accountId"), _settings: parsed });
  if (error) return { error: error.message.includes("exceeds administrator") ? "A value exceeds the administrator limit." : "Could not save risk settings.", values };
  revalidatePath("/app/risk");
  return { ok: true, message: "Risk settings saved. The bridge sends the stricter of your setting and the admin limit to the terminal." };
}


export async function submitIbAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireUser("/app/billing");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted." };
  const broker = str(fd, "broker"), account = str(fd, "account");
  const fieldErrors: Record<string, string> = {};
  if (broker.length < 2 || broker.length > 60) fieldErrors.broker = "Broker name is required";
  if (!/^[0-9]{4,16}$/.test(account)) fieldErrors.account = "MT5 login must be 4–16 digits";
  if (Object.keys(fieldErrors).length) return { fieldErrors, values: { broker, account } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_ib_verification", { _broker: broker, _account: account });
  if (error) return { error: error.code === "23505" ? "You already have a pending IB request." : "Could not submit the request.", values: { broker, account } };
  // No revalidatePath here: re-rendering would unmount this form mid-transition (observed stuck pending state).
  return { ok: true, message: "Submitted. An administrator will verify your account in the broker's partner portal." };
}
