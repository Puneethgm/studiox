'use client';

// "Add plan" / "Edit plan": a right-hand sheet. Mounted fresh each time it opens, so the form always starts from the plan
// it was opened for. Closing with unsaved changes asks "Discard changes?".

import { useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field, SwitchRow, TextField } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { BILLING_CYCLES, BILLING_INTERVAL_UNITS } from '@/lib/billingCycles';
import { redirectToLoginFromHere } from '@/lib/sessionGuard';
import type { Plan } from '@/lib/types';
import { createPlan, updatePlan, type PlanInput } from './actions';
import { sentence } from './format';

interface Form { planName: string; price: string; billingCycle: string; billingInterval: string; count: string; features: string; isActive: boolean }
type Errors = Partial<Record<keyof Form, string>>;

const toForm = (p: Plan | null): Form => p
  ? { planName: p.planName, price: (p.priceSgd / 100).toFixed(2), billingCycle: p.billingCycle, billingInterval: p.billingInterval || 'week', count: String(p.billingIntervalCount || 1), features: p.features.join('\n'), isActive: p.isActive }
  : { planName: '', price: '', billingCycle: 'monthly', billingInterval: 'week', count: '1', features: '', isActive: true };

function validate(f: Form): Errors {
  const e: Errors = {};
  if (!f.planName.trim()) e.planName = 'Enter a plan name.';
  if (!/^\d+(\.\d{1,2})?$/.test(f.price.trim())) e.price = 'Enter a price like 29.00, or 0 if there’s no charge.';
  if (f.billingCycle === 'custom' && !(/^\d+$/.test(f.count.trim()) && Number(f.count) >= 1)) e.count = 'Enter a whole number, 1 or more.';
  return e;
}

// The API names its fields differently from the form.
const FIELD: Record<string, keyof Form> = { planName: 'planName', priceSgd: 'price', billingCycle: 'billingCycle', billingInterval: 'count', billingIntervalCount: 'count', features: 'features', isActive: 'isActive' };

export function PlanSheet({ studioId, currency, plan, onClose, onSaved }: {
  studioId: string; currency: string; plan: Plan | null; onClose: () => void; onSaved: (plan: Plan | null, input: PlanInput) => void;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const init = useMemo(() => toForm(plan), []); // eslint-disable-line react-hooks/exhaustive-deps -- fresh per open
  const [f, setF] = useState<Form>(init);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = useRef(false);

  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const errors: Errors = { ...(tried ? validate(f) : {}), ...serverErrors };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((s) => ({ ...s, [k]: v })); setServerErrors({}); setFormError(null); };

  async function requestClose() {
    if (dirty && !saving && !saved.current) {
      const ok = await confirmDialog({ title: 'Discard changes?', message: 'Your changes won’t be saved.', confirmLabel: 'Discard', destructive: true });
      if (!ok) return;
    }
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.keys(validate(f)).length) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const input: PlanInput = {
      planName: f.planName.trim(),
      priceSgd: Math.round(parseFloat(f.price) * 100),
      billingCycle: f.billingCycle,
      billingInterval: f.billingInterval,
      billingIntervalCount: parseInt(f.count, 10) || 1,
      features: f.features.split('\n').map((s) => s.trim()).filter(Boolean),
      isActive: f.isActive,
    };
    setSaving(true);
    setFormError(null);
    const res = plan ? await updatePlan(studioId, plan.id, input) : await createPlan(studioId, input);
    setSaving(false);
    if (!res.ok) {
      if (res.code === 'unauthorized') { redirectToLoginFromHere(); return; }
      const fields: Errors = {};
      for (const [k, msg] of Object.entries(res.details ?? {})) { const key = FIELD[k]; if (key) fields[key] = msg; }
      setServerErrors(fields);
      setFormError(res.error);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    saved.current = true;
    toast(plan ? `${input.planName} updated` : `${input.planName} added`);
    onSaved(res.plan ?? null, input);
    onClose();
  }

  const cycleKnown = BILLING_CYCLES.some((c) => c.value === f.billingCycle);

  return (
    <Sheet
      open onClose={requestClose} fullBelow="sm" title={plan ? 'Edit plan' : 'Add plan'}
      footer={<>
        <Button variant="ghost" onClick={requestClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={formId} loading={saving}>{plan ? 'Save plan' : 'Add plan'}</Button>
      </>}
    >
      <form id={formId} ref={formRef} onSubmit={submit} noValidate className="space-y-5">
        <Field label="Name" error={errors.planName}>
          {(id, described) => (
            <Input id={id} fieldSize="dense" aria-describedby={described} invalid={!!errors.planName} value={f.planName} placeholder="e.g. Premium" onChange={(e) => set('planName', e.target.value)} />
          )}
        </Field>

        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Price" error={errors.price}>
            {(id, described) => (
              <TextField
                id={id} inputMode="decimal" fieldSize="dense" aria-describedby={described} invalid={!!errors.price} placeholder="0.00"
                prefix={<span className="pl-3.5 text-[14px] text-[var(--text-secondary)]">{currency}</span>}
                value={f.price} onChange={(e) => set('price', e.target.value)}
              />
            )}
          </Field>
          <Field label="Billing cycle" error={errors.billingCycle}>
            {(id, described) => (
              <Select id={id} fieldSize="dense" aria-describedby={described} invalid={!!errors.billingCycle} value={f.billingCycle} onChange={(e) => set('billingCycle', e.target.value)}>
                {BILLING_CYCLES.map((c) => <option key={c.value} value={c.value}>{sentence(c.label)}</option>)}
                {!cycleKnown && <option value={f.billingCycle}>{f.billingCycle}</option>}
              </Select>
            )}
          </Field>
        </div>

        {f.billingCycle === 'custom' && (
          <Field label="Charge every" error={errors.count}>
            {(id, described) => (
              <div className="flex gap-2">
                <Input id={id} type="number" min={1} step={1} inputMode="numeric" fieldSize="dense" className="w-24" aria-describedby={described} invalid={!!errors.count} value={f.count} onChange={(e) => set('count', e.target.value)} />
                <Select aria-label="Unit" fieldSize="dense" className="flex-1" value={f.billingInterval} onChange={(e) => set('billingInterval', e.target.value)}>
                  {BILLING_INTERVAL_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                </Select>
              </div>
            )}
          </Field>
        )}

        <SwitchRow title="Active" description="Turn off to stop offering this plan to customers." checked={f.isActive} onChange={(v) => set('isActive', v)} />

        <Field label="Features" hint="One per line.">
          {(id, described) => (
            <Textarea id={id} rows={5} aria-describedby={described} placeholder={'e.g. Free delivery\nPriority booking'} value={f.features} onChange={(e) => set('features', e.target.value)} />
          )}
        </Field>

        {formError && <p role="alert" className="text-[14px] font-medium text-red-600 dark:text-red-400">{formError}</p>}
      </form>
    </Sheet>
  );
}
