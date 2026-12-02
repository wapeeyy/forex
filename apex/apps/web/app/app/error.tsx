"use client";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-xl border border-negative/30 px-6 py-14 text-center">
      <AlertTriangle className="size-6 text-negative" aria-hidden />
      <h2 className="mt-4 text-base font-semibold">Something went wrong loading this page.</h2>
      <p className="mt-2 max-w-md text-sm text-muted">No action was taken on your account. Try again, and contact support if it keeps happening.</p>
      <Button className="mt-6" variant="outline" onClick={reset}>Try again</Button>
    </div>
  );
}
