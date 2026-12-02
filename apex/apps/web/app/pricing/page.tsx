import type { Metadata } from "next";
import Link from "next/link";
import { Check, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Container, PageHero, Section } from "@/components/site/section";

export const metadata: Metadata = { title: "Pricing", description: "Monthly APEX subscriptions, with a discounted plan for verified IB clients." };

/** `soon` items are shown with a "Coming soon" label — never sold as available. */
const included: { label: string; soon?: boolean }[] = [
  { label: "AUTO mode — EA control (PAUSE, SAFE_STOP, RESUME)" },
  { label: "INDICATOR mode — live market data & alerts", soon: true },
  { label: "MANUAL mode — order execution", soon: true },
  { label: "1 connected MT5 account" },
  { label: "EA control with confirmed state" },
  { label: "Risk limits & audit log" },
  { label: "In-app notifications" },
  { label: "iPhone-ready web app" },
];

const plans = [
  { name: "Standard", tag: null, note: "Monthly billing. Cancel any time.", cta: "Request access" },
  { name: "IB Partner", tag: "Discounted", note: "For clients registered under the APEX partner IB code. Discount applies only after the account is verified.", cta: "Request access" },
];

export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title="Simple monthly plans."
        description="Pricing will be published before early access opens. Payments will run through a licensed payment provider — APEX never stores card details."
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
                <span className="text-4xl font-semibold tracking-tight">To be announced</span>
              </p>
              <p className="mt-1 text-sm text-subtle">per month</p>
              <p className="mt-6 text-sm leading-relaxed text-muted">{p.note}</p>
              <ul className="mt-8 grid gap-3 border-t border-border pt-8 text-sm">
                {included.map((i) => (
                  <li key={i.label} className={`flex items-center gap-3 ${i.soon ? "text-muted" : ""}`}>
                    {i.soon ? <Clock className="size-4 shrink-0 text-subtle" aria-hidden /> : <Check className="size-4 shrink-0 text-foreground/70" aria-hidden />}
                    <span>{i.label}</span>
                    {i.soon && <Badge variant="neutral" className="ml-auto shrink-0">Coming soon</Badge>}
                  </li>
                ))}
              </ul>
              <Button asChild className="mt-10" size="lg" variant={p.tag ? "primary" : "outline"}>
                <Link href="/register">{p.cta}</Link>
              </Button>
            </div>
          ))}
        </Container>
        <Container>
          <p className="mt-10 text-sm leading-relaxed text-subtle">
            IB status is verified manually against the broker partner portal. Holding an account with a broker does not by itself qualify for the
            IB plan. Subscription gives access to software only and does not include trading signals, advice or account management.
          </p>
        </Container>
      </Section>
    </>
  );
}
