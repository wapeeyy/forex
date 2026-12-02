import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { mainNav } from "@/lib/site";
import { Container } from "./section";

export function SiteFooter() {
  return (
    <footer className="border-t border-border pb-[env(safe-area-inset-bottom)]">
      <Container className="grid gap-12 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
            Trading infrastructure for MetaTrader 5. Confirmed execution state, account isolation and risk controls by design.
          </p>
        </div>
        <div>
          <p className="eyebrow mb-4">Platform</p>
          <ul className="grid gap-2.5 text-sm">
            {mainNav.map((i) => (
              <li key={i.href}>
                <Link href={i.href} className="text-foreground/80 hover:text-foreground">
                  {i.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-4">Account</p>
          <ul className="grid gap-2.5 text-sm">
            <li><Link href="/login" className="text-foreground/80 hover:text-foreground">Log in</Link></li>
            <li><Link href="/register" className="text-foreground/80 hover:text-foreground">Create account</Link></li>
            <li><Link href="/terms" className="text-foreground/80 hover:text-foreground">Terms (draft)</Link></li>
            <li><Link href="/privacy" className="text-foreground/80 hover:text-foreground">Privacy (draft)</Link></li>
            <li><Link href="/risk-disclosure" className="text-foreground/80 hover:text-foreground">Risk disclosure (draft)</Link></li>
            <li><Link href="/design-system" className="text-foreground/80 hover:text-foreground">Design system</Link></li>
          </ul>
        </div>
      </Container>
      <Container className="border-t border-border py-8">
        <p className="text-xs leading-relaxed text-subtle">
          <strong className="font-medium text-muted">Risk warning.</strong> Trading leveraged products such as forex and CFDs carries a high
          level of risk and may not be suitable for all investors. You can lose more than your initial deposit. APEX is a software platform and
          does not provide investment advice, manage funds or guarantee results. Past performance is not indicative of future results.
        </p>
        <p className="mt-4 text-xs text-subtle">© {new Date().getFullYear()} APEX. All rights reserved.</p>
      </Container>
    </footer>
  );
}
