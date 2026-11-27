import type { Metadata } from "next";
import { Container, PageHero, Section } from "@/components/site/section";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/site/status-badge";
import { DemoLabel } from "@/components/site/demo-label";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

const colors = [
  ["background", "#0a0a0a"], ["surface", "#121212"], ["surface-2", "#181818"], ["border", "#262626"],
  ["foreground", "#f5f5f5"], ["muted", "#8a8a8a"], ["accent", "#e0202f"], ["positive", "#3ecf8e"],
  ["negative", "#f0525a"], ["warning", "#e8b04b"], ["info", "#6aa8ff"],
] as const;

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-border py-10">
      <p className="eyebrow mb-6">{title}</p>
      {children}
    </div>
  );
}

export default function DesignSystemPage() {
  return (
    <>
      <PageHero eyebrow="Design system" title="APEX UI kit" description="Tokens and components used across the public site and the terminal." />
      <Section className="pt-6 sm:pt-8">
        <Container>
          <Block title="Colour">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {colors.map(([n, h]) => (
                <div key={n} className="overflow-hidden rounded-lg border border-border">
                  <div className="h-16" style={{ background: h }} />
                  <div className="p-3"><p className="text-xs font-medium">{n}</p><p className="num text-[11px] text-subtle">{h}</p></div>
                </div>
              ))}
            </div>
          </Block>
          <Block title="Type">
            <p className="text-5xl font-semibold tracking-tight">Display 48</p>
            <p className="mt-3 text-2xl font-semibold tracking-tight">Heading 24</p>
            <p className="mt-3 text-base text-muted">Body 16 — Inter, with tabular figures for numbers: <span className="num text-foreground">10,184.60</span></p>
          </Block>
          <Block title="Buttons">
            <div className="flex flex-wrap gap-3">
              <Button>Primary</Button><Button variant="accent">Accent</Button><Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button><Button variant="danger">Close all</Button><Button disabled>Disabled</Button>
            </div>
          </Block>
          <Block title="Status">
            <div className="flex flex-wrap gap-2">
              {(["RUNNING", "PAUSED", "STOPPED", "ERROR", "DISCONNECTED", "UNKNOWN"] as const).map((s) => <StatusBadge key={s} state={s} />)}
              <Badge variant="accent">Accent</Badge><Badge variant="info">Info</Badge><DemoLabel />
            </div>
          </Block>
          <Block title="Form & card">
            <div className="grid gap-6 md:grid-cols-2">
              <div className="grid gap-2"><Label htmlFor="lot">Lot size</Label><Input id="lot" placeholder="0.01" inputMode="decimal" /></div>
              <Card>
                <CardHeader><CardTitle>Card title</CardTitle><CardDescription>Supporting text in muted grey.</CardDescription></CardHeader>
                <CardContent><p className="num text-2xl">+184.60</p></CardContent>
              </Card>
            </div>
          </Block>
        </Container>
      </Section>
    </>
  );
}
