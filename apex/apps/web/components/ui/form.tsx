"use client";
import * as React from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "./button";
import { Input } from "./input";
import { Label } from "./label";
import { cn } from "@/lib/utils";

export function SubmitButton({ children, pendingText, ...props }: ButtonProps & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-busy={pending} {...props}>
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {pending ? pendingText ?? "Please wait…" : children}
    </Button>
  );
}

export function Field({
  label, name, error, hint, className, ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode; name: string; error?: string; hint?: React.ReactNode }) {
  const id = props.id ?? name;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("grid gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={name} aria-invalid={!!error} aria-describedby={describedBy}
        className={error ? "border-negative/60 focus-visible:border-negative" : undefined} {...props} />
      {error ? <p id={`${id}-error`} className="text-xs text-negative">{error}</p>
        : hint ? <p id={`${id}-hint`} className="text-xs text-subtle">{hint}</p> : null}
    </div>
  );
}

export function SelectField({ label, name, error, options, defaultValue, disabled }: {
  label: string; name: string; error?: string; options: { value: string; label: string }[]; defaultValue?: string; disabled?: boolean;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={name}>{label}</Label>
      <select id={name} name={name} defaultValue={defaultValue} disabled={disabled} aria-invalid={!!error}
        className="h-11 w-full rounded-md border border-border-strong bg-background px-3 text-[15px] text-foreground focus-visible:border-foreground/60 focus-visible:outline-none disabled:opacity-50">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {error && <p className="text-xs text-negative">{error}</p>}
    </div>
  );
}
