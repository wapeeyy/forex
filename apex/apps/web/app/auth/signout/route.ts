import { publicOrigin } from "@/lib/supabase/env";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnv } from "@/lib/supabase/env";

async function signOut(request: NextRequest) {
  const url = new URL(request.url);
  const origin = publicOrigin(url.origin);
  if (supabaseEnv()) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  const reason = url.searchParams.get("reason");
  const res = NextResponse.redirect(new URL(reason === "disabled" ? "/login?error=disabled" : "/login?signed_out=1", origin), { status: 303 });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Clear-Site-Data", '"cache"');
  return res;
}

export const POST = signOut;
export const GET = signOut;   // used for forced sign-out of disabled accounts
