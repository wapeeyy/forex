"use client";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { setAccountStatusAction, setAdminRoleAction } from "@/lib/actions/admin";

export function StatusActions({ userId, status, name }: { userId: string; status: string; name: string }) {
  const options = [
    { to: "ACTIVE", label: "Reactivate", tone: "primary" as const, desc: `${name} will regain full access.` },
    { to: "SUSPENDED", label: "Suspend", tone: "danger" as const, desc: `${name} can still sign in and view data, but trading features and account changes are blocked.` },
    { to: "DISABLED", label: "Disable", tone: "danger" as const, desc: `${name} is signed out everywhere and can no longer sign in. This is recorded in the audit log.` },
  ].filter((o) => o.to !== status);
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <ConfirmDialog key={o.to} trigger={<Button variant={o.tone === "danger" ? "danger" : "outline"} size="sm">{o.label}</Button>}
          title={`${o.label} this account?`} description={o.desc} confirmLabel={o.label} tone={o.tone}
          hidden={{ userId, status: o.to }} action={setAccountStatusAction} />
      ))}
    </div>
  );
}

export function AdminRoleAction({ userId, isAdmin, name }: { userId: string; isAdmin: boolean; name: string }) {
  return (
    <ConfirmDialog
      trigger={<Button variant={isAdmin ? "danger" : "outline"} size="sm">{isAdmin ? "Revoke admin" : "Grant admin"}</Button>}
      title={isAdmin ? "Revoke administrator access?" : "Grant administrator access?"}
      description={isAdmin ? `${name} will lose access to the admin area.` : `${name} will be able to view all users and change customer account status. Only the owner can grant or revoke this.`}
      confirmLabel={isAdmin ? "Revoke admin" : "Grant admin"} tone={isAdmin ? "danger" : "primary"}
      hidden={{ userId, grant: String(!isAdmin) }} action={setAdminRoleAction}
    />
  );
}
