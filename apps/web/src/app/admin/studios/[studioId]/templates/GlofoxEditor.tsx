'use client';

// Glofox plan mapping: four optional codes (one-off payments, subscriptions) saved with the business's own settings. Saving sends only these four.

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { updateStudioSettings } from '../settings/actions';
import { GLOFOX_FIELDS, type GlofoxMapping } from './logic';
import { EditorFooter } from './parts';
import { useSave } from './save';

const GROUPS: { title: string; hint: string; membershipId: keyof GlofoxMapping; planCode: keyof GlofoxMapping }[] = [
  { title: 'One-off payments', hint: 'Used when a customer pays a one-off amount.', membershipId: 'trialGlofoxMembershipId', planCode: 'trialGlofoxPlanCode' },
  { title: 'Subscriptions', hint: 'Used when a customer starts a repeating plan.', membershipId: 'membershipGlofoxMembershipId', planCode: 'membershipGlofoxPlanCode' },
];

export function GlofoxEditor({ studioId, studioSlug, saved, onSaved, onDirty }: {
  studioId: string; studioSlug: string; saved: GlofoxMapping; onSaved: (next: GlofoxMapping) => void; onDirty: (dirty: boolean) => void;
}) {
  const [values, setValues] = useState(saved);
  const save = useSave();
  const dirty = GLOFOX_FIELDS.some((k) => values[k] !== saved[k]);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty || save.saving) return;
    const next = Object.fromEntries(GLOFOX_FIELDS.map((k) => [k, values[k].trim()])) as unknown as GlofoxMapping;
    if (await save.run(() => updateStudioSettings(studioId, studioSlug, next), 'Glofox plan mapping saved')) { setValues(next); onSaved(next); }
  }

  return (
    <Card title="Glofox plan mapping" subtitle="Match the plans you sell here to Glofox, so payments create the right Glofox membership." serifTitle>
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.saving} className="m-0 min-w-0 space-y-6 border-0 p-0">
          {GROUPS.map((g) => (
            <section key={g.title} aria-labelledby={`glofox-${g.membershipId}`}>
              <h4 id={`glofox-${g.membershipId}`} className="text-[15px] font-medium text-site-ink2">{g.title}</h4>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{g.hint}</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {([['Membership ID', g.membershipId], ['Plan code', g.planCode]] as const).map(([label, key]) => (
                  <Field key={key} label={label} error={save.fieldErrors[key]}>
                    {(id, described) => <Input id={id} value={values[key]} invalid={!!save.fieldErrors[key]} aria-describedby={described} autoComplete="off" spellCheck={false} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />}
                  </Field>
                ))}
              </div>
            </section>
          ))}
          <p className="text-[13px] text-[var(--text-secondary)]">All four are optional. Leave them empty to skip creating a Glofox membership.</p>
        </fieldset>
        <EditorFooter dirty={dirty} saving={save.saving} error={save.error} onDiscard={() => { setValues(saved); save.clear(); }} />
      </form>
    </Card>
  );
}
