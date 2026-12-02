"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import type { FormState } from "./state";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const UUID = /^[0-9a-f-]{36}$/i;

export async function createAlertAction(_: FormState, fd: FormData): Promise<FormState> {
  await requireUser("/app/indicator");
  const values = { account: str(fd, "account"), symbol: str(fd, "symbol").toUpperCase(), direction: str(fd, "direction"), price: str(fd, "price"), note: str(fd, "note") };
  const fieldErrors: Record<string, string> = {};
  if (!UUID.test(values.account)) return { error: "Choose a trading account first.", values };
  if (!/^[A-Z0-9._#+-]{1,32}$/.test(values.symbol)) fieldErrors.symbol = "Enter a symbol, e.g. XAUUSD.";
  if (!["ABOVE", "BELOW"].includes(values.direction)) fieldErrors.direction = "Choose above or below.";
  const price = Number(values.price);
  if (!values.price || !Number.isFinite(price) || price <= 0 || price > 1e9) fieldErrors.price = "Enter a price greater than 0.";
  if (values.note.length > 80) fieldErrors.note = "Keep the note under 80 characters.";
  if (Object.keys(fieldErrors).length) return { fieldErrors, values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("price_alerts_create", { _account: values.account, _symbol: values.symbol, _direction: values.direction, _price: price, _note: values.note || null });
  if (error) return { values, error: error.code === "54000" ? "You already have 20 active alerts. Remove one first." : error.code === "42501" ? "You can't add alerts to this account." : "Couldn't save the alert. Try again." };
  revalidatePath("/app/indicator");
  return { ok: true, message: `Alert set: ${values.symbol} ${values.direction === "ABOVE" ? "at or above" : "at or below"} ${price}.` };
}

export async function deleteAlertAction(fd: FormData): Promise<void> {
  await requireUser("/app/indicator");
  const id = str(fd, "id");
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  await supabase.from("price_alerts").delete().eq("id", id);
  revalidatePath("/app/indicator");
}
