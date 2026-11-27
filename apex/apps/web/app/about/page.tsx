import type { Metadata } from "next";
import { Container, PageHero, Section } from "@/components/site/section";

export const metadata: Metadata = { title: "About", description: "Why APEX exists and how it is built." };

const values = [
  ["Truth over optimism", "A trading interface that hides uncertainty is dangerous. APEX shows UNKNOWN when it does not know."],
  ["Strategy is sacred", "Your EA logic stays yours and stays untouched. APEX integrates beside it, never inside it."],
  ["Isolation is non-negotiable", "One user can never see or control another user's account. Enforced in the database, the API and the worker."],
  ["Quiet design", "Black, white, one accent. Nothing on screen that does not help you make a decision."],
];

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow="About APEX"
        title="Engineering discipline, applied to trading."
        description="APEX was started by a forex introducing broker who runs an expert advisor every day and wanted institutional-grade control of it from a phone — without trusting a dashboard that guesses."
      />
      <Section>
        <Container>
          <div className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
          {values.map(([t, b], i) => (
            <div key={t} className="bg-background p-7 sm:p-9">
              <span className="num text-xs text-subtle">0{i + 1}</span>
              <h2 className="mt-6 text-xl font-semibold tracking-tight">{t}</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">{b}</p>
            </div>
          ))}
        </div>
        </Container>
      </Section>
    </>
  );
}
