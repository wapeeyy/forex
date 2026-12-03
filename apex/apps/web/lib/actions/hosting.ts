"use server";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";

const UUID = /^[0-9a-f-]{36}$/i;

export async function hostingKeyAction(): Promise<{ available: boolean; worker_id?: string; public_key?: string }> {
  await requireUser("/app/accounts");
  const supabase = await createClient();
  const { data } = await supabase.rpc("hosting_public_key");
  return (data as { available: boolean; worker_id?: string; public_key?: string }) ?? { available: false };
}

/** Receives ONLY ciphertext — the password was encrypted in the customer's browser. */
export async function requestHostingAction(input: { account: string; worker: string; template: string; server: string; ciphertext: string }): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await requireUser("/app/accounts");
  if (ctx.profile.account_status !== "ACTIVE") return { error: "Your account is restricted." };
  if (!UUID.test(input.account) || !UUID.test(input.worker)) return { error: "Reload the page and try again." };
  if (!/^[A-Za-z0-9 ._()-]{2,80}$/.test(input.server.trim())) return { error: "Enter the MT5 server name exactly as your broker shows it." };
  if (!/^[A-Za-z0-9+/=]{100,2000}$/.test(input.ciphertext)) return { error: "Encryption failed in your browser. Try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("hosting_request", { _account: input.account, _worker: input.worker, _template: input.template, _server: input.server.trim(), _ciphertext: input.ciphertext });
  if (error) {
    return { error: error.code === "23505" ? "This account is already hosted or being set up." : error.code === "55000" ? "No hosting capacity right now. Try again later." : "Couldn't start hosting. Try again." };
  }
  return { ok: true };
}

export async function stopHostingAction(account: string): Promise<{ ok?: boolean; error?: string }> {
  await requireUser("/app/accounts");
  if (!UUID.test(account)) return { error: "Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("hosting_stop", { _account: account });
  return error ? { error: "Couldn't stop hosting." } : { ok: true };
}
