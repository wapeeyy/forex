export const site = {
  name: "APEX",
  tagline: "Trading infrastructure, engineered.",
  description:
    "APEX connects your MetaTrader 5 accounts to a secure command layer — run, pause and monitor your expert advisor with confirmed execution state, risk limits and full audit trails.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
};

export const mainNav = [
  { href: "/product", label: "Product" },
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/about", label: "About" },
  { href: "/faq", label: "FAQ" },
] as const;

/** Development phase status, shown honestly on the public site. */
export const buildStatus = {
  short: "Private beta · Not live",
  label: "Private beta — demo accounts only",
  liveTrading: false,
} as const;
