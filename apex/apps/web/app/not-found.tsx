import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-[80dvh] flex-col items-center justify-center px-4 text-center">
      <p className="num text-sm text-subtle">404</p>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">Page not found.</h1>
      <Button asChild variant="outline" className="mt-8"><Link href="/">Back to APEX</Link></Button>
    </div>
  );
}
