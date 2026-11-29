'use client';

import { useId, type Ref, type RefObject } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field, TextField } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { FeatureList } from './FeatureList';
import { cycleOptions, type Draft } from './logic';

/** The editor under the preview cards, for the selected plan. Every change shows on its card straight away. */
export function EditPanel({ draft, was, errors, saving, onlyPlan, panelRef, nameRef, onChange, onPopular, onBlur, onRemove }: {
  draft: Draft;
  was: string | null;
  /** Only the messages that may show now (after leaving a field, or after Save). */
  errors: { name?: string; price?: string };
  saving: boolean;
  /** The last plan can't be removed. */
  onlyPlan: boolean;
  panelRef: RefObject<HTMLElement | null>;
  nameRef: Ref<HTMLInputElement>;
  onChange: (change: Partial<Draft>) => void;
  onPopular: (on: boolean) => void;
  onBlur: (field: 'name' | 'price') => void;
  onRemove: () => void;
}) {
  const id = useId();
  const name = draft.name.trim() || 'New plan';
  return (
    <section ref={panelRef} aria-labelledby={`${id}-title`} className="rounded-[14px] border border-[var(--border-default)] bg-white p-5 shadow-card [container-type:inline-size] dark:bg-zinc-900">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 id={`${id}-title`} className="min-w-0 truncate font-display text-[22px] font-normal leading-6 tracking-[-0.01em] text-site-ink2 dark:text-zinc-100">Edit {name}</h3>
        <p className="text-[13px] text-[var(--text-secondary)]">Changes appear on the card above</p>
      </div>

      {/* A disabled fieldset switches off every control inside while the save is in flight. */}
      <fieldset disabled={saving} className="min-w-0">
        <div className="mt-4 grid grid-cols-1 gap-6 [@container(min-width:600px)]:grid-cols-2 [@container(min-width:600px)]:gap-8">
          <div className="min-w-0 space-y-4">
            <Field label="Name" error={errors.name}>
              {(field, described) => (
                <Input id={field} ref={nameRef} fieldSize="dense" aria-describedby={described} aria-required invalid={!!errors.name} autoComplete="off"
                  value={draft.name} onChange={(e) => onChange({ name: e.target.value })} onBlur={() => onBlur('name')} />
              )}
            </Field>

            <div className="grid grid-cols-2 items-start gap-3">
              <Field label="Price" error={errors.price} hint={was ? <span className="tabular-nums">was {was}</span> : undefined}>
                {(field, described) => (
                  <TextField id={field} fieldSize="dense" inputMode="decimal" autoComplete="off" aria-describedby={described} invalid={!!errors.price} className="tabular-nums"
                    prefix={<span className="pl-3.5 pr-0.5 text-[14px] text-[var(--text-secondary)]">$</span>}
                    value={draft.price} onChange={(e) => onChange({ price: e.target.value })} onBlur={() => onBlur('price')} />
                )}
              </Field>
              <Field label="Cycle">
                {(field) => (
                  <Select id={field} fieldSize="dense" value={draft.cycle} onChange={(e) => onChange({ cycle: e.target.value })}>
                    {cycleOptions(draft.cycle).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                )}
              </Field>
            </div>

            <Field label="Description">
              {(field) => <Textarea id={field} rows={3} className="!min-h-0 resize-none text-[14px]" value={draft.description} onChange={(e) => onChange({ description: e.target.value })} />}
            </Field>

            <div className="flex items-start gap-3">
              <Switch id={`${id}-popular`} checked={draft.highlight} onChange={onPopular} />
              <label htmlFor={`${id}-popular`} className="min-w-0 cursor-pointer">
                <span className="block text-[14px] font-medium leading-5 text-[var(--text-primary)]">Most popular</span>
                <span className="block text-[13px] leading-4 text-[var(--text-secondary)]">Only one plan can be highlighted.</span>
              </label>
            </div>
          </div>

          <div className="min-w-0">
            <p id={`${id}-features`} className="text-[14px] font-medium leading-5 text-[var(--text-primary)]">Features</p>
            <p className="mb-2 text-[13px] leading-4 text-[var(--text-secondary)]">Shown as ticks on the pricing card</p>
            <FeatureList labelledBy={`${id}-features`} features={draft.features} onChange={(features) => onChange({ features })} />
          </div>
        </div>

        <div className="mt-5 border-t border-[var(--border-default)] pt-3">
          <Button variant="ghost" className="-ml-3.5 !text-red-600 hover:!bg-red-500/10 dark:!text-red-400" leftIcon={<Trash2 className="h-4 w-4" />} disabled={onlyPlan} onClick={onRemove}
            title={onlyPlan ? 'Keep at least one plan' : undefined}>
            Remove plan
          </Button>
        </div>
      </fieldset>
    </section>
  );
}
