"use client";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/form";
import { setRiskLimitsAction } from "@/lib/actions/admin";
import { RISK_KEYS, validateRisk } from "@/lib/risk";

export function RiskLimitsForm({ userId, accountId, label, limits }: { userId: string; accountId: string; label: string; limits: Record<string, number> }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(RISK_KEYS.map((k) => [k.key, limits[k.key] != null ? String(limits[k.key]) : ""])));
  const { errors } = validateRisk(v);
  return (
    <form action={setRiskLimitsAction} className="grid gap-4 rounded-lg border border-border p-4" data-risk-limits={accountId}>
      <input type="hidden" name="userId" value={userId} /><input type="hidden" name="accountId" value={accountId} />
      <p className="text-sm font-medium">{label}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {RISK_KEYS.map((k) => (
          <div key={k.key} className="grid gap-1.5">
            <Label htmlFor={`${accountId}-${k.key}`} className="text-xs">{k.label} <span className="text-subtle">({k.unit})</span></Label>
            <Input id={`${accountId}-${k.key}`} name={k.key} inputMode="decimal" value={v[k.key]} onChange={(e) => setV({ ...v, [k.key]: e.target.value })} aria-invalid={!!errors[k.key]} />
            {errors[k.key] && <p className="text-xs text-negative">{errors[k.key]}</p>}
          </div>
        ))}
      </div>
      <div><SubmitButton size="sm" variant="outline" disabled={Object.keys(errors).length > 0}>Save ceilings</SubmitButton></div>
    </form>
  );
}
