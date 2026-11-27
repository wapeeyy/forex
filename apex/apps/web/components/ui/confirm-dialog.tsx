"use client";
import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "./button";

/** Confirmation for dangerous actions. Wraps a form so the action still runs server-side. */
export function ConfirmDialog({
  trigger, title, description, confirmLabel = "Confirm", tone = "danger", action, hidden,
}: {
  trigger: React.ReactNode; title: string; description: React.ReactNode; confirmLabel?: string;
  tone?: "danger" | "primary"; action: (fd: FormData) => void | Promise<void>; hidden?: Record<string, string>;
}) {
  const [open, setOpen] = React.useState(false);
  const [pending, start] = React.useTransition();
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-surface p-6 shadow-2xl">
          <Dialog.Title className="text-lg font-semibold tracking-tight">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-relaxed text-muted">{description}</Dialog.Description>
          <form
            className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"
            action={(fd) => start(async () => { await action(fd); setOpen(false); })}
          >
            {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <Dialog.Close asChild><Button type="button" variant="outline">Cancel</Button></Dialog.Close>
            <Button type="submit" variant={tone === "danger" ? "danger" : "primary"} disabled={pending}>
              {pending ? "Working…" : confirmLabel}
            </Button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
