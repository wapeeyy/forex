import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Container, PageHero, Section, SectionHeading } from "@/components/site/section";
import { ExecutionFlow } from "@/components/site/execution-flow";
import { StatusBadge } from "@/components/site/status-badge";

export const metadata: Metadata = { title: "Product", description: "How APEX connects MetaTrader 5, your EA and your phone." };

const commandStates = [
  ["PENDING", "Accepted by the backend, waiting for the agent."],
  ["ACKNOWLEDGED", "The execution agent received the command."],
  ["EXECUTING", "The APEX Bridge inside MT5 is carrying it out."],
  ["CONFIRMED", "Terminal state verified. Only now does the UI change."],
  ["FAILED", "Rejected by risk checks, the broker or the terminal — with the reason."],
  ["EXPIRED", "Not picked up in time. Never executed late."],
] as const;

const controls = [
  ["START", "Enable new strategy entries."],
  ["PAUSE", "Block new entries. Existing positions stay under protective management."],
  ["RESUME", "Allow strategy entries again."],
  ["STOP", "Disable entries under the documented safe-stop policy. Positions are not closed implicitly."],
  ["CLOSE ALL", "A separate, explicit command with confirmation. Closes only this EA's positions on this account."],
  ["EMERGENCY STOP", "Immediate halt of new activity, highest priority in the queue."],
] as const;

export default function ProductPage() {
  return (
    <>
      <PageHero
        eyebrow="Product"
        title="Your EA. Your account. One command layer."
        description="APEX does not replace your strategy. The APEX Bridge is a separate integration module that sits beside your existing expert advisor and exposes a controlled, audited interface to it."
      />

      <Section>
        <Container className="grid gap-14 lg:grid-cols-2">
          <SectionHeading
            eyebrow="Architecture"
            title="Eight hops, each with one job."
            description="The browser never talks to MT5 directly and never holds a secret. Every command is authenticated, validated, queued with a unique ID and confirmed by the terminal."
          />
          <ExecutionFlow />
        </Container>
      </Section>

      <Section className="border-t border-border">
        <Container>
          <SectionHeading eyebrow="EA control" title="Six commands. Clearly defined." />
          <div className="mt-12 grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {controls.map(([k, v]) => (
              <div key={k} className="bg-background p-6">
                <p className={`num text-sm font-semibold tracking-[0.12em] ${k === "EMERGENCY STOP" ? "text-accent" : ""}`}>{k}</p>
                <p className="mt-3 text-sm leading-relaxed text-muted">{v}</p>
              </div>
            ))}
          </div>
        </Container>
      </Section>

      <Section className="border-t border-border">
        <Container className="grid gap-14 lg:grid-cols-[1fr_1.2fr]">
          <SectionHeading
            eyebrow="Command lifecycle"
            title="Pressing a button is not the same as it happening."
            description="APEX tracks every command through six states. The EA badge reflects the terminal's reported state from a fresh heartbeat — not the button you pressed."
          />
          <div className="rounded-xl border border-border">
            {commandStates.map(([s, d]) => (
              <div key={s} className="flex flex-col gap-1 border-b border-border px-5 py-4 last:border-b-0 sm:flex-row sm:items-center sm:gap-6">
                <span className="num w-36 shrink-0 text-xs font-semibold tracking-[0.12em]">{s}</span>
                <span className="text-sm text-muted">{d}</span>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-5 py-4">
              <span className="mr-2 text-xs text-subtle">EA display states</span>
              {(["RUNNING", "PAUSED", "STOPPED", "ERROR", "DISCONNECTED", "UNKNOWN"] as const).map((s) => (
                <StatusBadge key={s} state={s} />
              ))}
            </div>
          </div>
        </Container>
      </Section>

      <Section className="border-t border-border">
        <Container className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">See everything APEX does.</h2>
          <Button asChild size="lg" variant="outline">
            <Link href="/features">All features <ArrowRight /></Link>
          </Button>
        </Container>
      </Section>
    </>
  );
}
