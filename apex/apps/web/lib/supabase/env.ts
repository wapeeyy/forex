/** Public Supabase config. Only the URL and the ANON key may ever reach the browser. */
export function supabaseEnv(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/**
 * Public origin for redirects. Behind a reverse proxy the server may see its internal address (e.g. localhost:3000),
 * so redirects use NEXT_PUBLIC_SITE_URL when it is set; otherwise the request's own origin.
 */
export function publicOrigin(requestOrigin: string): string {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (!site) return requestOrigin;
  try {
    return new URL(site).origin;
  } catch {
    return requestOrigin;
  }
}
