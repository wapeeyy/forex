import { cn } from "@/lib/utils";

export function Container({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8", className)} {...props} />;
}

export function Section({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("py-20 sm:py-28", className)} {...props} />;
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "left",
}: {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  align?: "left" | "center";
}) {
  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center")}>
      {eyebrow && <p className="eyebrow mb-4">{eyebrow}</p>}
      <h2 className="text-3xl font-semibold leading-[1.1] tracking-tight text-balance sm:text-[2.6rem]">{title}</h2>
      {description && <p className="mt-5 text-base leading-relaxed text-muted text-pretty sm:text-lg">{description}</p>}
    </div>
  );
}

export function PageHero({ eyebrow, title, description }: { eyebrow: string; title: React.ReactNode; description?: React.ReactNode }) {
  return (
    <div className="relative border-b border-border">
      <div className="grid-lines pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
      <Container className="relative pb-16 pt-32 sm:pb-20 sm:pt-40">
        <p className="eyebrow mb-5 animate-fade-up">{eyebrow}</p>
        <h1 className="max-w-3xl animate-fade-up text-4xl font-semibold leading-[1.05] tracking-tight text-balance sm:text-6xl">{title}</h1>
        {description && (
          <p className="mt-6 max-w-2xl animate-fade-up text-base leading-relaxed text-muted text-pretty sm:text-lg [animation-delay:80ms]">
            {description}
          </p>
        )}
      </Container>
    </div>
  );
}
