import type { Metadata } from "next";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Container, PageHero, Section } from "@/components/site/section";
import { faqs } from "@/lib/faq";

export const metadata: Metadata = { title: "FAQ", description: "Frequently asked questions about APEX." };



export default function FaqPage() {
  return (
    <>
      <PageHero eyebrow="FAQ" title="Straight answers." />
      <Section className="pt-10 sm:pt-14">
        <Container className="max-w-3xl">
          <Accordion type="single" collapsible defaultValue="0">
            {faqs.map(([q, a], i) => (
              <AccordionItem key={q} value={String(i)}>
                <AccordionTrigger>{q}</AccordionTrigger>
                <AccordionContent>{a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Container>
      </Section>
    </>
  );
}
