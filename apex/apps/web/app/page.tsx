import Link from "next/link";
import { ArrowRight, Bot, LineChart, MousePointerClick, ShieldCheck, Radio, Fingerprint, ScrollText, Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Container, Section, SectionHeading } from "@/components/site/section";
import { TerminalPreview } from "@/components/site/terminal-preview";
import { ExecutionFlow } from "@/components/site/execution-flow";
import { buildStatus } from "@/lib/site";

const modes = [
  {
    code: "A",
    name: "AUTO",
    icon: Bot,
    lead: "Your expert advisor, under command.",
    body: "Connect your MT5 account and control the EA — start, pause, resume, stop — with every state confirmed by the terminal itself.",
    points: ["Balance, equity & margin", "Confirmed EA state", "Win rate & drawdown"],
  },
  {
    code: "B",
    name: "INDICATOR",
    icon: LineChart,
    lead: "Signals with a clear source.",
    body: "Charts with RSI, EMA, MACD, support and resistance, trend context and alerts — with simulated data always labelled as such.",
    points: ["RSI · EMA · MACD", "Support & resistance", "Price alerts"],
  },
  {
    code: "C",
    name: "MANUAL",
    icon: MousePointerClick,
    lead: "Precise manual execution.",
    body: "Lot size, stop loss, take profit, partial close and breakeven with a live risk/reward read-out — enabled only after the execution layer passes testing.",
    points: ["SL / TP & breakeven", "Partial close", "Risk / reward"],
  },
];

const principles = [
  { icon: Radio, title: "Confirmed, never assumed", body: "An EA is shown as RUNNING only when a fresh heartbeat from the MT5 agent says so. Stale or missing data shows UNKNOWN or DISCONNECTED." },
  { icon: Fingerprint, title: "Isolated by account", body: "Every account has its own identity, command channel, configuration, logs and permissions. No shared terminal sessions, no shared credentials." },
  { icon: Gauge, title: "Risk limits in two places", body: "Limits are validated by the backend and enforced again inside the EA, so safety holds even if the cloud connection drops." },
  { icon: ScrollText, title: "Every command audited", body: "Each command carries a unique ID, owner, account, timestamp and result — PENDING through CONFIRMED, FAILED or EXPIRED. Duplicates are rejected." },
];

export default function HomePage() {
  return (
    <>
      {/* HERO */}
      <div className="relative overflow-hidden">
        <div className="grid-lines pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_50%_0%,black,transparent_65%)]" />
        <div className="pointer-events-none absolute left-1/2 top-[-280px] h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-accent/[0.07] blur-[120px]" />
        <Container className="relative pb-20 pt-32 sm:pb-28 sm:pt-44">
          <div className="max-w-3xl">
            <Badge variant="neutral" className="mb-7 animate-fade-up">
              <span className="size-1.5 rounded-full bg-accent" aria-hidden />
              <span className="sm:hidden">Phase {buildStatus.phase} · Not live</span>
              <span className="hidden sm:inline">{buildStatus.label} · Live trading not enabled</span>
            </Badge>
            <h1 className="animate-fade-up text-[2.7rem] font-semibold leading-[1.02] tracking-[-0.035em] text-balance sm:text-7xl">
              Trading infrastructure,
              <br className="hidden sm:block" /> <span className="text-muted">engineered.</span>
            </h1>
            <p className="mt-7 max-w-xl animate-fade-up text-base leading-relaxed text-muted text-pretty sm:text-lg [animation-delay:80ms]">
              APEX connects your MetaTrader 5 accounts to a secure command layer. Run your expert advisor, monitor every position and hold the line
              on risk — from a browser or your iPhone.
            </p>
            <div className="mt-10 flex animate-fade-up flex-col gap-3 sm:flex-row [animation-delay:140ms]">
              <Button asChild size="lg">
                <Link href="/register">
                  Request access <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/product">How APEX works</Link>
              </Button>
            </div>
          </div>

          <div className="mt-16 animate-fade-up sm:mt-20 [animation-delay:220ms]">
            <TerminalPreview />
          </div>
        </Container>
      </div>

      {/* MODES */}
      <Section className="border-t border-border">
        <Container>
          <SectionHeading
            eyebrow="Three modes"
            title="One terminal. Three ways to trade."
            description="Automate with your own EA, read the market with indicators, or execute by hand — each mode built on the same confirmed account state."
          />
          <div className="mt-14 grid gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
            {modes.map((m) => (
              <article key={m.name} className="flex flex-col bg-background p-6 sm:p-8">
                <div className="flex items-center justify-between">
                  <m.icon className="size-5 text-foreground" aria-hidden />
                  <span className="num text-xs text-subtle">MODE {m.code}</span>
                </div>
                <h3 className="mt-10 text-sm font-semibold tracking-[0.3em]">{m.name}</h3>
                <p className="mt-3 text-xl font-medium tracking-tight">{m.lead}</p>
                <p className="mt-3 text-sm leading-relaxed text-muted">{m.body}</p>
                <ul className="mt-8 grid gap-2 border-t border-border pt-6 text-[13px] text-foreground/80">
                  {m.points.map((p) => (
                    <li key={p} className="flex items-center gap-2.5">
                      <span className="h-px w-3 bg-accent" aria-hidden />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </Container>
      </Section>

      {/* EXECUTION PATH */}
      <Section className="border-t border-border bg-surface/40">
        <Container className="grid items-center gap-14 lg:grid-cols-[1fr_1.1fr]">
          <SectionHeading
            eyebrow="Execution path"
            title="From your phone to the broker — every hop authenticated."
            description="Commands travel through an authenticated service to an execution agent that runs beside your MT5 terminal. The APEX Bridge inside MT5 reports back what actually happened."
          />
          <ExecutionFlow />
        </Container>
      </Section>

      {/* PRINCIPLES */}
      <Section className="border-t border-border">
        <Container>
          <SectionHeading eyebrow="Safety by design" title="Built to tell you the truth about your account." />
          <div className="mt-14 grid gap-x-10 gap-y-12 sm:grid-cols-2">
            {principles.map((p) => (
              <div key={p.title} className="flex gap-5">
                <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-border-strong">
                  <p.icon className="size-[18px]" aria-hidden />
                </div>
                <div>
                  <h3 className="text-base font-semibold tracking-tight">{p.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{p.body}</p>
                </div>
              </div>
            ))}
          </div>
        </Container>
      </Section>

      {/* CTA */}
      <Section className="border-t border-border">
        <Container>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-surface px-6 py-14 text-center sm:px-12 sm:py-20">
            <div className="grid-lines pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
            <ShieldCheck className="relative mx-auto size-7 text-accent" aria-hidden />
            <h2 className="relative mx-auto mt-6 max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
              Precision is a discipline.
            </h2>
            <p className="relative mx-auto mt-5 max-w-lg text-muted">
              APEX is in active development. Create an account to be notified when early access opens for demo accounts.
            </p>
            <div className="relative mt-9 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" variant="accent">
                <Link href="/register">Request access</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/pricing">View pricing</Link>
              </Button>
            </div>
          </div>
        </Container>
      </Section>
    </>
  );
}
