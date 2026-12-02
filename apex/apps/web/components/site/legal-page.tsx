import { Alert } from "@/components/ui/alert";
import { Container, PageHero, Section } from "@/components/site/section";

export type LegalSection = { h: string; p: string[] };

export const LEGAL_VERSION = "DRAFT 0.1 — 2026-12-02";

/** Shared layout for /terms, /privacy and /risk-disclosure. All three are DRAFTS pending legal review. */
export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  return (
    <>
      <PageHero eyebrow="Legal" title={title} description={intro} />
      <Section className="pt-8 sm:pt-10">
        <Container className="max-w-3xl">
          <Alert tone="warning" className="mb-10">
            <strong>DRAFT — pending legal review.</strong> This document is not final and is not legal advice. Items in
            [square brackets] are still to be confirmed by the owner and a lawyer. Version: {LEGAL_VERSION}.
          </Alert>
          <div className="grid gap-10">
            {sections.map((s, i) => (
              <section key={s.h}>
                <h2 className="text-lg font-semibold tracking-tight">{i + 1}. {s.h}</h2>
                {s.p.map((t) => <p key={t} className="mt-3 text-sm leading-relaxed text-muted">{t}</p>)}
              </section>
            ))}
          </div>
        </Container>
      </Section>
    </>
  );
}
