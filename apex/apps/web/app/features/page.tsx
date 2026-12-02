import type { Metadata } from "next";
import { Container, PageHero, Section } from "@/components/site/section";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Features", description: "AUTO, INDICATOR and MANUAL modes, risk management, notifications and security." };

type Group = { name: string; phase: number; items: string[]; soon?: string };
const groups: Group[] = [
  { name: "AUTO terminal", phase: 4, items: ["Connect MT5 accounts", "Balance, equity, margin, free margin", "Floating P/L & open positions", "Start · pause · resume · stop", "EA parameters", "Win rate, drawdown, SL/TP statistics", "Daily P/L & history"] },
  { name: "INDICATOR terminal", phase: 4, soon: "Demo data only — live data & alerts coming soon", items: ["Trading charts", "RSI · EMA · MACD", "Support & resistance", "Trend information", "Signal notifications", "Price alerts", "Indicator configuration"] },
  { name: "MANUAL terminal", phase: 4, soon: "Layout only — order execution coming soon", items: ["Buy / sell ticket", "Lot size, SL, TP", "Close & partial close", "Modify SL / TP", "Breakeven", "Risk / reward display", "Position history"] },
  { name: "Risk engine", phase: 7, items: ["Risk per trade", "Max daily loss", "Max open positions", "Max drawdown", "Max lot & exposure", "Max EA instances", "Every change logged"] },
  { name: "Notifications", phase: 6, items: ["EA started · paused · stopped", "Position opened · closed", "SL / TP triggered", "Daily loss limit reached", "Broker / MT5 / worker disconnected", "Subscription expiring"] },
  { name: "Security", phase: 10, items: ["Supabase Auth & RLS", "Role-based access", "Per-account worker tokens", "Rate limiting", "No broker passwords stored", "Admin two-factor (TOTP)", "Audit logs", "TLS everywhere"] },
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero
        eyebrow="Features"
        title="Everything needed to run an EA seriously."
        description="Below is the full scope of APEX. Each group shows the roadmap phase in which it is delivered — nothing is marked as available before it has been built and tested."
      />
      <Section>
        <Container>
          <div className="grid gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <div key={g.name} className="bg-background p-6 sm:p-8">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight">{g.name}</h2>
                {g.soon ? <Badge>Coming soon</Badge> : <Badge>Phase {g.phase}</Badge>}
              </div>
              {g.soon && <p className="mt-2 text-xs text-subtle">{g.soon}</p>}
              <ul className="mt-6 grid gap-2.5 text-sm text-muted">
                {g.items.map((i) => (
                  <li key={i} className="flex gap-3">
                    <span className="mt-[9px] h-px w-3 shrink-0 bg-border-strong" aria-hidden />
                    {i}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        </Container>
      </Section>
    </>
  );
}
