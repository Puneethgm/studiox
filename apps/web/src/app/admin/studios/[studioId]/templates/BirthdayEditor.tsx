'use client';

// The birthday message: text (default or custom), an optional image, and the time of day it is sent. All three are one draft with
// one Save (the image and the time never save themselves). Saved through the birthday-template Server Action.

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { MessageImageField } from '@/components/messages/MessageImageField';
import { BIRTHDAY_TOKENS, samplesFor } from '@/components/messages/tokens';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Select } from '@/components/ui/Select';
import { saveBirthdayTemplate, type BirthdayTemplateData } from '../settings/actions';
import { DEFAULT_BIRTHDAY, effectiveZone, parseTime, timeOptions, timeValue, zoneDiffers, zoneText } from './logic';
import { EditorFooter, MessageField, useMessageDraft } from './parts';
import { useSave } from './save';

export function BirthdayEditor({ studioId, businessName, businessTimezone, saved, onSaved, onDirty }: {
  studioId: string; businessName: string;
  /** The business's own zone (Settings → Availability); empty when it has none. */
  businessTimezone: string;
  saved: BirthdayTemplateData; onSaved: (next: BirthdayTemplateData) => void; onDirty: (dirty: boolean) => void;
}) {
  const id = useId();
  const savedZone = effectiveZone(saved.timezone, businessTimezone);
  const savedTime = timeValue(saved.sendHour, saved.sendMinute);
  const draft = useMessageDraft(saved.messageTemplate, DEFAULT_BIRTHDAY);
  const [imageUrl, setImageUrl] = useState(saved.imageUrl);
  const [time, setTime] = useState(savedTime);
  const [zone, setZone] = useState(savedZone);
  const [uploading, setUploading] = useState(false);
  const save = useSave();
  const dirty = draft.dirty || imageUrl !== saved.imageUrl || time !== savedTime || zone !== savedZone;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);

  const options = timeOptions(parseTime(time) ?? undefined);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = parseTime(time);
    if (!dirty || save.saving || uploading || !t) return;
    const next: BirthdayTemplateData = { messageTemplate: draft.value, imageUrl, sendHour: t.hour, sendMinute: t.minute, timezone: zone };
    if (await save.run(() => saveBirthdayTemplate(studioId, next), 'Birthday message saved')) {
      onSaved(next);
      if (next.messageTemplate === '') draft.showDefault();
    }
  }

  // Reset saves an empty message only. The image and the time stay as they were saved; edits to them stay in the draft.
  async function resetToDefault() {
    if (saved.messageTemplate === '') return draft.showDefault(); // only a copy of the default was being edited
    const ok = await confirmDialog({ title: 'Reset to the default text?', message: 'Your own message is removed and the default text is sent instead.', confirmLabel: 'Reset', cancelLabel: 'Keep my message' });
    if (!ok) return;
    const next: BirthdayTemplateData = { ...saved, messageTemplate: '', timezone: savedZone };
    if (await save.run(() => saveBirthdayTemplate(studioId, next), 'Using the default text')) { onSaved(next); draft.showDefault(); }
  }

  const discard = () => { draft.discard(); setImageUrl(saved.imageUrl); setTime(savedTime); setZone(savedZone); save.clear(); };

  return (
    <Card
      title="Birthday message" serifTitle
      subtitle={<>Sent on a customer’s birthday, after you approve it on the <Link href={`/admin/studios/${studioId}/birthdays`} className="text-site-ink2 underline underline-offset-2 hover:text-site-ink">Birthdays</Link> page.</>}
    >
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.saving} className="m-0 min-w-0 border-0 p-0">
          <div className="space-y-6">
            <MessageField
              id={`${id}-message`} draft={draft} defaultText={DEFAULT_BIRTHDAY} tokens={BIRTHDAY_TOKENS} businessName={businessName}
              samples={samplesFor(BIRTHDAY_TOKENS, businessName)} imageUrl={imageUrl} error={save.fieldErrors.messageTemplate} onUseDefault={() => void resetToDefault()}
            />
            <MessageImageField businessId={studioId} url={imageUrl} onChange={setImageUrl} onBusy={setUploading} />
            <div>
              <label htmlFor={`${id}-time`} className="text-[14px] font-medium text-[var(--text-primary)]">Send time</label>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <Select id={`${id}-time`} value={time} invalid={!!save.fieldErrors.sendHour} onChange={(e) => setTime(e.target.value)} className="w-32" aria-describedby={`${id}-time-hint`}>
                  {options.map((v) => <option key={v} value={v}>{v}</option>)}
                </Select>
                <span className="text-[14px] text-[var(--text-primary)]">in {zoneText(zone)}</span>
              </div>
              {save.fieldErrors.sendHour && <p role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">{save.fieldErrors.sendHour}</p>}
              <p id={`${id}-time-hint`} className="mt-1.5 text-[13px] text-[var(--text-secondary)]">Approved messages are sent from this time each day.</p>
              {zoneDiffers(zone, businessTimezone) && (
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-[13px] text-[var(--text-secondary)]">This message uses its own time zone. Your business time zone is {zoneText(businessTimezone)}.</p>
                  <Button variant="secondary" size="sm" onClick={() => setZone(businessTimezone)}>Use the business time zone</Button>
                </div>
              )}
            </div>
          </div>
        </fieldset>
        <EditorFooter dirty={dirty} saving={save.saving} disabled={uploading} error={save.error} onDiscard={discard} />
      </form>
    </Card>
  );
}
