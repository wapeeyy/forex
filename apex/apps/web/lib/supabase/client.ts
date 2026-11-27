"use client";
import { createBrowserClient } from "@supabase/ssr";

/** Browser client — anon key only. Session lives in cookies managed by @supabase/ssr. */
export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}
