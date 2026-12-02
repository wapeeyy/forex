"use client";
import { useMemo, useState } from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EA_PARAMS, validateEaParams } from "@/lib/ea-catalog";
import { NotAvailableButton } from "./not-available";

/**
 * Displays the customer-facing EA inputs with descriptions and validates edits locally.
 * Saving is NOT available: nothing is sent to the EA. The EA keeps using the values set in MT5.
 */
export function EaConfigForm() {
  const defaults = useMemo(() => Object.fromEntries(EA_PARAMS.map((p) => [p.key, p.default])), []);
  const [values, setValues] = useState<Record<string, number | boolean>>(defaults);
  const [checked, setChecked] = useState(false);
  const errors = validateEaParams(values);
  const groups = [...new Set(EA_PARAMS.map((p) => p.group))];
  const changed = EA_PARAMS.filter((p) => values[p.key] !== p.default).length;

  return (
    <form onSubmit={(e) => { e.preventDefault(); setChecked(true); }} noValidate className="grid gap-8">
      <Alert tone="info">These are the EA&apos;s default inputs. Editing here only checks your values — it does <strong>not</strong> change the EA. Change inputs in MT5 until remote configuration is approved.</Alert>
      {groups.map((g) => (
        <fieldset key={g} className="grid gap-5">
          <legend className="eyebrow mb-4">{g}</legend>
          <div className="grid gap-5 sm:grid-cols-2">
            {EA_PARAMS.filter((p) => p.group === g).map((p) => (
              <div key={p.key} className="grid content-start gap-2" data-param={p.key}>
                {p.type === "bool" ? (
                  <label className="flex items-center gap-3 text-[13px] font-medium">
                    <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={values[p.key] as boolean}
                      onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.checked }))} />
                    {p.label}
                  </label>
                ) : (
                  <>
                    <Label htmlFor={`p-${p.key}`}>{p.label} {p.unit && <span className="font-normal text-subtle">· {p.unit}</span>}</Label>
                    <Input id={`p-${p.key}`} type="number" inputMode="decimal" step={p.step} min={p.min} max={p.max}
                      value={String(values[p.key])} aria-invalid={!!errors[p.key]}
                      onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.value === "" ? Number.NaN : Number(e.target.value) }))} />
                  </>
                )}
                <p className="text-xs leading-relaxed text-subtle">{p.help} <span className="num">Default: {String(p.default)}</span></p>
                {errors[p.key] && <p className="text-xs text-negative" role="alert">{errors[p.key]}</p>}
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      {checked && (Object.keys(errors).length ? <Alert tone="error">{Object.keys(errors).length} value(s) need fixing.</Alert>
        : <Alert tone="success">All values are valid ({changed} changed from default). Nothing was sent to the EA.</Alert>)}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline">Check values</Button>
        <Button type="button" variant="ghost" onClick={() => { setValues(defaults); setChecked(false); }}>Reset to defaults</Button>
        <NotAvailableButton>Save to EA</NotAvailableButton>
      </div>
    </form>
  );
}
