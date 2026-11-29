'use client';

// "Reply style": the tone every reply starts from, the style learned from the team's own replies, and how often it is relearned.
// Everything saves by itself with the same indicator in the card header: the tone at once, the profile and the interval after a short pause.

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { FieldHint } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { Textarea } from '@/components/ui/Textarea';
import { fmtDate } from '@/app/admin/leads/data';
import { updateCommunicationStyle, updateReplyTone, updateStyleRefreshInterval } from './actions';
import { convertInterval, friendlyError, intervalError, intervalFromMinutes, intervalMinutes, type Unit } from './logic';
import { SaveState } from './SaveState';
import { useAutosave } from './useAutosave';

export type Tone = 'professional' | 'casual' | 'friendly';

export function ReplyStyleTab({ studioId, tone: initialTone, styleProfile, styleUpdatedAt, intervalMinutes: initialMinutes }: {
  studioId: string; tone: Tone; styleProfile: string; styleUpdatedAt?: string; intervalMinutes: number;
}) {
  const [tone, setTone] = useState<Tone>(initialTone);
  const toneSave = useAutosave(tone, async (v) => { const r = await updateReplyTone(studioId, v); return r.ok ? null : friendlyError(r.error); }, { delay: 0 });

  const [profile, setProfile] = useState(styleProfile);
  const profileSave = useAutosave(profile, async (v) => { const r = await updateCommunicationStyle(studioId, v); return r.ok ? null : friendlyError(r.error); });

  const start = intervalFromMinutes(initialMinutes);
  const [value, setValue] = useState(start.value);
  const [unit, setUnit] = useState<Unit>(start.unit);
  const problem = intervalError(value, unit);
  const minutes = intervalMinutes(value, unit);
  // The saved value is in minutes, so a valid change of unit that keeps the same time saves nothing.
  const intervalSave = useAutosave(problem ? null : minutes, async (m) => {
    if (m === null) return null;
    const r = await updateStyleRefreshInterval(studioId, m);
    return r.ok ? null : friendlyError(r.error);
  }, { delay: 800, enabled: !problem });
  const shownError = problem ?? (intervalSave.status === 'error' ? intervalSave.error : undefined);

  return (
    <div className="max-w-[720px] space-y-5">
      <Card serifTitle title="Overall tone" action={<SaveState status={toneSave.status} onRetry={() => void toneSave.retry()} />}>
        <Tabs<Tone>
          label="Overall tone" value={tone} onChange={setTone}
          items={[{ key: 'professional', label: 'Professional' }, { key: 'casual', label: 'Casual' }, { key: 'friendly', label: 'Friendly' }]}
        />
        <FieldHint>Professional is the default. The style learned from your team below is applied on top of the tone you pick.</FieldHint>
      </Card>

      <Card serifTitle title="How your team talks to customers" action={<SaveState status={profileSave.status} onRetry={() => void profileSave.retry()} />}>
        <Textarea
          aria-label="How your team talks to customers" rows={7} value={profile} onChange={(e) => setProfile(e.target.value)}
          placeholder="Once your team has sent enough replies, this fills in automatically: a short summary of your tone, phrasing and how you handle pricing questions. Edit it any time. Your edit stays until enough new replies come in to justify a fresh rebuild."
        />
        <FieldHint>
          {styleUpdatedAt
            ? <>Last learned <span suppressHydrationWarning>{fmtDate(styleUpdatedAt, false)}</span>. Rebuilt automatically from your team’s replies.</>
            : 'Not learned yet. It needs a batch of replies from your team first. You can also write it yourself in the meantime.'}
        </FieldHint>
      </Card>

      <Card serifTitle title="Relearn at least every" action={<SaveState status={problem ? 'idle' : intervalSave.status} onRetry={() => void intervalSave.retry()} />}>
        <Field
          label="Time between relearns" error={shownError}
          hint="How often the system checks whether enough new replies have come in to relearn your style. For example, 4 hours means at most one relearn every 4 hours, and only if there’s new material. It never relearns from nothing."
        >
          {(id, d) => (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id={id} aria-describedby={d} type="number" inputMode="decimal" min={0} step="any" fieldSize="dense" className="w-28 text-[14px]"
                invalid={!!problem} value={value} onChange={(e) => setValue(e.target.value)}
              />
              <Select
                aria-label="Unit" fieldSize="dense" className="w-28 text-[14px]" value={unit}
                onChange={(e) => { const to = e.target.value as Unit; setValue((v) => convertInterval(v, unit, to)); setUnit(to); }}
              >
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </Select>
            </div>
          )}
        </Field>
      </Card>
    </div>
  );
}
