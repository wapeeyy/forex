import { PageHeader } from "@/components/app/page-parts";
import { ChangePasswordForm, SignOutEverywhere } from "@/components/app/forms";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireUser("/app/settings");
  return (
    <>
      <PageHeader eyebrow="Account" title="Settings" description={<>Signed in as <span className="text-foreground">{ctx.email}</span>.</>} />
      <section className="rounded-xl border border-border p-5 sm:p-7">
        <h2 className="text-base font-semibold tracking-tight">Password</h2>
        <p className="mb-6 mt-1 text-sm text-muted">Changing your password signs out your other devices.</p>
        <ChangePasswordForm />
      </section>
      <section className="mt-6 rounded-xl border border-border p-5 sm:p-7">
        <h2 className="text-base font-semibold tracking-tight">Sessions</h2>
        <p className="mb-6 mt-1 text-sm text-muted">Lost a device? End every active session immediately.</p>
        <SignOutEverywhere />
      </section>
    </>
  );
}
