import type { Metadata } from "next";
import Link from "next/link";
import { Check, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Container, PageHero, Section } from "@/components/site/section";

export const metadata: Metadata = { title: "Pricing", description: "APEX Starter RM49/month and Plus RM79/month. Annual plans: pay 10 months, get 12." };

/** `soon` items are shown with a "Coming soon" label — never sold as available. */
const included: { label: string; soon?: boolean }[] = [
  { label: "AUTO mode — EA control (PAUSE, SAFE_STOP, RESUME)" },
  { label: "INDICATOR mode — live charts from your terminal & price alerts" },
  { label: "MANUAL mode — market orders, close & SL/TP from your terminal (SL required)" },
  { label: "Up to 3 base EAs" },
  { label: "EA control with confirmed state" },
  { label: "Risk limits & audit log" },
  { label: "In-app notifications" },
  { label: "iPhone-ready web app" },
];

/** Prices approved by the owner (2026-12-02). Payments are not open yet — no card is charged. */
const plans = [
  { name: "Starter", monthly: "RM49", yearly: "RM490", accounts: "1 MT5 account", extra: null, tag: null },
  { name: "Plus", monthly: "RM79", yearly: "RM790", accounts: "Up to 3 MT5 accounts", extra: null, tag: "Most flexible" },
];

export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title="Simple plans in Ringgit."
        description="Monthly or yearly — yearly is 10 months' price for 12 months. Payments open after early access and will run through a licensed payment provider; APEX never stores card details."
      />
      <Section>
        <Container className="grid gap-6 md:grid-cols-2">
          {plans.map((p) => (
            <div key={p.name} className={`flex flex-col rounded-xl border p-7 sm:p-9 ${p.tag ? "border-border-strong bg-surface" : "border-border"}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold tracking-tight">{p.name}</h2>
                {p.tag && <Badge variant="accent">{p.tag}</Badge>}
              </div>
              <p className="mt-8 flex items-baseline gap-2">
                <span className="text-4xl font-semibold tracking-tight">{p.monthly}</span>
                <span className="text-sm text-subtle">/ month</span>
              </p>
              <p className="mt-1 text-sm text-subtle">or {p.yearly} / year (2 months free)</p>
              <p className="mt-6 text-sm leading-relaxed text-muted">
                {p.accounts}
                {p.extra ? ` · ${p.extra}` : ""}
              </p>
              <ul className="mt-8 grid gap-3 border-t border-border pt-8 text-sm">
                {[{ label: p.accounts }, ...included, ...(p.extra ? [{ label: p.extra }] : [])].map((i: { label: string; soon?: boolean }) => (
                  <li key={i.label} className={`flex items-center gap-3 ${i.soon ? "text-muted" : ""}`}>
                    {i.soon ? <Clock className="size-4 shrink-0 text-subtle" aria-hidden /> : <Check className="size-4 shrink-0 text-foreground/70" aria-hidden />}
                    <span>{i.label}</span>
                    {i.soon && <Badge variant="neutral" className="ml-auto shrink-0">Coming soon</Badge>}
                  </li>
                ))}
              </ul>
              <Button asChild className="mt-10" size="lg" variant={p.tag ? "primary" : "outline"}>
                <Link href="/register">Get early access</Link>
              </Button>
            </div>
          ))}
        </Container>
        <Container>
          <div className="mt-10 rounded-xl border border-border p-7 sm:p-9">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-semibold tracking-tight">Add-on EA</h2>
              <p className="text-2xl font-semibold tracking-tight">
                RM40 <span className="text-sm font-normal text-subtle">one-time</span>
              </p>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Extra EAs beyond the base set. Pay once; usable while your subscription is active.
            </p>
          </div>
          <p className="mt-10 text-sm leading-relaxed text-subtle">
            Payments are not open yet — nothing is charged during early access. Subscription gives access to software only and does not include
            trading signals, advice or account management. Trading involves significant risk of loss.
          </p>
        </Container>
      </Section>
    </>
  );
}
