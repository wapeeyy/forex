import { PageHeader } from "@/components/app/page-parts";
import { ProfileForm } from "@/components/app/forms";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const ctx = await requireUser("/app/profile");
  return (
    <>
      <PageHeader eyebrow="Account" title="Profile" description="Your personal details. Role, account status and subscription are managed by APEX and cannot be changed here." />
      <div className="rounded-xl border border-border p-5 sm:p-7"><ProfileForm profile={ctx.profile} email={ctx.email} readOnly={ctx.profile.account_status !== "ACTIVE"} /></div>
    </>
  );
}
