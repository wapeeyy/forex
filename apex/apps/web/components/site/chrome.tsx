"use client";
import { usePathname } from "next/navigation";

/** Hides the marketing header/footer inside the authenticated app and admin areas. */
export function MarketingChrome({ children }: { children: React.ReactNode }) {
  const path = usePathname() ?? "/";
  if (path === "/app" || path.startsWith("/app/") || path === "/admin" || path.startsWith("/admin/")) return null;
  return <>{children}</>;
}
