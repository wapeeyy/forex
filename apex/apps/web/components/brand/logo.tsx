import { cn } from "@/lib/utils";

/** APEX mark: a single ascending chevron — original artwork. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-6", className)}>
      <path d="M4 25 16 6l12 19h-5.2L16 14.2 9.2 25z" fill="currentColor" />
      <path d="M13.6 25 16 21.2 18.4 25z" fill="var(--accent)" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-[0.42em]">APEX</span>
    </span>
  );
}
