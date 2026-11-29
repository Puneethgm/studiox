'use client';

// "New offer" / "Edit offer": a right-hand sheet. Mounted fresh each time it opens, so the form always starts from the offer
// it was opened for. Closing with unsaved changes asks "Discard changes?".

import { useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field, SwitchRow, TextField } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { redirectToLoginFromHere } from '@/lib/sessionGuard';
import { createOffer, updateOffer, type Offer, type OfferInput } from './actions';

interface Form { name: string; price: string; description: string; terms: string; isActive: boolean }
type Errors = Partial<Record<keyof Form, string>>;

const toForm = (o: Offer | null): Form => o
  ? { name: o.name, price: (o.priceSgd / 100).toFixed(2), description: o.description, terms: o.terms, isActive: o.isActive }
  : { name: '', price: '', description: '', terms: '', isActive: true };

function validate(f: Form): Errors {
  const e: Errors = {};
  const price = f.price.trim();
  if (!f.name.trim()) e.name = 'Enter a name';
  if (price.startsWith('-')) e.price = 'Price can’t be negative';
  else if (price && !/^\d+(\.\d{1,2})?$/.test(price)) e.price = 'Enter a price like 24.00, or 0 for a free offer';
  return e;
}

// The API names its fields differently from the form.
const FIELD: Record<string, keyof Form> = { name: 'name', priceSgd: 'price', description: 'description', terms: 'terms', isActive: 'isActive' };

export function OfferSheet({ studioId, currency, offer, onClose, onSaved }: {
  studioId: string; currency: string; offer: Offer | null; onClose: () => void; onSaved: (offer: Offer | null, input: OfferInput) => void;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const init = useMemo(() => toForm(offer), []); // eslint-disable-line react-hooks/exhaustive-deps -- fresh per open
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
    const input: OfferInput = {
      name: f.name.trim(),
      description: f.description.trim(),
      terms: f.terms.trim(),
      priceSgd: Math.round(parseFloat(f.price.trim() || '0') * 100), // blank means free
      isActive: f.isActive,
    };
    setSaving(true);
    setFormError(null);
    const res = offer ? await updateOffer(studioId, offer.id, input) : await createOffer(studioId, input);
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
    toast(offer ? 'Offer saved' : 'Offer added');
    onSaved(res.offer ?? null, input);
    onClose();
  }

  return (
    <Sheet
      open onClose={requestClose} fullBelow="sm" title={offer ? 'Edit offer' : 'New offer'}
      footer={<>
        <Button variant="ghost" onClick={requestClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={formId} loading={saving}>Save offer</Button>
      </>}
    >
      <form id={formId} ref={formRef} onSubmit={submit} noValidate className="space-y-5">
        <Field label="Name" error={errors.name}>
          {(id, described) => (
            <Input id={id} fieldSize="dense" aria-describedby={described} invalid={!!errors.name} value={f.name} placeholder="e.g. First visit 20% off" onChange={(e) => set('name', e.target.value)} />
          )}
        </Field>

        <Field label="Price" hint="Use 0 for a free offer" error={errors.price} className="max-w-[200px]">
          {(id, described) => (
            <TextField
              id={id} inputMode="decimal" fieldSize="dense" aria-describedby={described} invalid={!!errors.price} placeholder="0.00"
              prefix={<span className="pl-3.5 text-[14px] text-[var(--text-secondary)]">{currency.toUpperCase()}</span>}
              value={f.price} onChange={(e) => set('price', e.target.value)}
            />
          )}
        </Field>

        <Field label="Description" optional error={errors.description}>
          {(id, described) => (
            <Textarea id={id} rows={2} className="min-h-0" aria-describedby={described} invalid={!!errors.description} placeholder="Who it’s for" value={f.description} onChange={(e) => set('description', e.target.value)} />
          )}
        </Field>

        <Field label="Terms" optional error={errors.terms}>
          {(id, described) => (
            <Textarea id={id} rows={3} className="min-h-0" aria-describedby={described} invalid={!!errors.terms} placeholder="e.g. Valid 30 days from purchase. One per person." value={f.terms} onChange={(e) => set('terms', e.target.value)} />
          )}
        </Field>

        <SwitchRow title="Active" description="Turn off to stop your assistant quoting this offer." checked={f.isActive} onChange={(v) => set('isActive', v)} />

        {formError && <p role="alert" className="text-[14px] font-medium text-red-600 dark:text-red-400">{formError}</p>}
      </form>
    </Sheet>
  );
}
