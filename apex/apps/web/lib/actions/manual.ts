"use server";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import type { FormState } from "./state";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const num = (s: string) => (s === "" ? Number.NaN : Number(s));
const UUID = /^[0-9a-f-]{36}$/i, KEY = /^[A-Za-z0-9:_-]{8,80}$/;

function tradeError(message: string, code?: string): string {
  if (message.includes("platform owner")) return "MANUAL trading is not switched on by the platform owner yet.";
  if (message.includes("not enabled for this account")) return "Turn on MANUAL for this account first (settings below).";
  if (message.includes("terminal offline")) return "Your terminal hasn't reported in the last 60 seconds — check MT5 and the APEX Bridge.";
  if (message.includes("blocking new entries")) return "Your risk limits are blocking new orders right now.";
  if (message.includes("stop loss")) return "A stop loss is required.";
  if (message.includes("max lot")) return message.replace(/^.*?volume/i, "Volume");
  if (code === "54000") return "Too many open requests — wait for the terminal to process them.";
  if (code === "42501") return "You can't trade on this account.";
  return "The order could not be requested.";
}

export async function configureManualAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireUser("/app/manual");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted." };
  const account = str(fd, "account"), enabled = str(fd, "enabled") === "true", maxLot = num(str(fd, "maxLot")), confirm = str(fd, "confirm");
  const values = { maxLot: str(fd, "maxLot"), confirm };
  if (!UUID.test(account)) return { error: "Choose an account.", values };
  if (!Number.isFinite(maxLot) || maxLot < 0.01 || maxLot > 100) return { fieldErrors: { maxLot: "Between 0.01 and 100 lots." }, values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("manual_trading_configure", { _account: account, _enabled: enabled, _max_lot: maxLot, _confirm: enabled ? confirm : null });
  if (error) return { values, ...(error.message.includes("typed confirmation") ? { fieldErrors: { confirm: "Type the phrase exactly as shown." } } : { error: "Couldn't save MANUAL settings." }) };
  // The client refreshes after the action settles (revalidating here can leave the form stuck pending).
  return { ok: true, message: enabled ? `MANUAL is on for this account (max ${maxLot} lots per order).` : "MANUAL is off for this account." };
}

export interface TradeState { ok?: boolean; error?: string; message?: string; commandId?: string }

/** Queues ONE order/close/modify for the terminal. Nothing is executed here: the bridge executes and confirms with the broker result. */
export async function tradeAction(_: TradeState, fd: FormData): Promise<TradeState> {
  const ctx = await requireUser("/app/manual");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted." };
  const type = str(fd, "type"), account = str(fd, "account"), key = str(fd, "idempotencyKey");
  if (!UUID.test(account)) return { error: "Choose an account." };
  if (!KEY.test(key)) return { error: "Missing request key — reload the page." };
  let params: Record<string, unknown>;
  if (type === "OPEN_MARKET") {
    params = { symbol: str(fd, "symbol").toUpperCase(), side: str(fd, "side"), volume: num(str(fd, "volume")), sl: num(str(fd, "sl")), tp: str(fd, "tp") ? num(str(fd, "tp")) : 0 };
    if (!Number.isFinite(params.sl as number) || (params.sl as number) <= 0) return { error: "A stop loss is required." };
  } else if (type === "CLOSE_POSITION") {
    params = { ticket: str(fd, "ticket"), volume: str(fd, "volume") ? num(str(fd, "volume")) : 0 };
  } else if (type === "MODIFY_SLTP") {
    params = { ticket: str(fd, "ticket"), sl: num(str(fd, "sl")), tp: str(fd, "tp") ? num(str(fd, "tp")) : 0 };
    if (!Number.isFinite(params.sl as number) || (params.sl as number) <= 0) return { error: "A stop loss is required." };
  } else return { error: "Unknown request." };
  if (Object.values(params).some((v) => typeof v === "number" && !Number.isFinite(v))) return { error: "Check the numbers you entered." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_trade_command", { _account: account, _type: type, _idempotency_key: key, _params: params });
  if (error) return { error: tradeError(error.message, error.code) };
  return { ok: true, commandId: (data as { id: string }).id, message: "Sent to your terminal. Waiting for the broker result — nothing is confirmed yet." };
}
