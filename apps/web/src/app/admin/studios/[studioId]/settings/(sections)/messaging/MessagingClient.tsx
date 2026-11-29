'use client';

import { useMemo } from 'react';
import { Combobox } from '@/components/ui/Combobox';
import { Field, SwitchRow } from '@/components/ui/Field';
import { FormCard } from '@/components/ui/FormCard';
import { Select } from '@/components/ui/Select';
import { saveAiHours, saveColdLeads, saveSending, saveTiming } from './actions';
import { checkWhole, FIELD_GRID, NumberField } from './NumberField';
import { timeOptions, timeZoneItems } from './timeZones';

export interface MessagingSettings {
  spacing: number; dailyLimit: number;
  neverRepliedDays: number; quietDays: number;
  firstMessageMinutes: number; aiReplySeconds: number; staffWindowMinutes: number;
  aiHours: { enabled: boolean; start: string; end: string; timezone: string };
}

// The API gives no zone for the daily limit and the old screen said Singapore, so that's what we say. When the backend
// resets per business, show the business's own time zone here instead.
const DAILY_LIMIT_RESET = 'Resets at midnight, Singapore time.';

export function MessagingClient({ studioId, initial: s }: { studioId: string; initial: MessagingSettings }) {
  const times = useMemo(() => timeOptions(s.aiHours.start, s.aiHours.end), [s.aiHours.start, s.aiHours.end]);
  const zones = useMemo(() => timeZoneItems(s.aiHours.timezone), [s.aiHours.timezone]);

  return (
    <div className="space-y-4">
      <FormCard
        title="WhatsApp sending"
        subtitle="Meta gives unverified WhatsApp Business numbers a low daily tier, so pacing and capping automated messages keeps your number from being flagged."
        initial={{ gap: String(s.spacing), limit: String(s.dailyLimit) }}
        validate={(v) => ({ gap: checkWhole(v.gap, 0, 300), limit: checkWhole(v.limit, 0) })}
        onSave={(v) => saveSending(studioId, Number(v.gap), Number(v.limit))}
      >
        {({ values, set, errors }) => (
          <div className={FIELD_GRID}>
            <NumberField
              label="Gap between messages" unit="seconds" value={values.gap} onChange={(x) => set('gap', x)} error={errors.gap}
              hint="Wait this long after each WhatsApp message before sending the next one from the same number, including a batch of new leads. 0 to 300."
            />
            <NumberField
              label="Daily limit" unit="per day" value={values.limit} onChange={(x) => set('limit', x)} error={errors.limit}
              hint={<>Covers automations, AI replies and scheduled sends. Replies your team types in a conversation are never counted or blocked. 0 means no limit. {DAILY_LIMIT_RESET}</>}
            />
          </div>
        )}
      </FormCard>

      <FormCard
        title="Cold leads"
        subtitle="When a lead moves to the Cold column in your pipeline. A background check runs about every 15 minutes, so a lead can take that long to appear or clear."
        initial={{ never: String(s.neverRepliedDays), quiet: String(s.quietDays) }}
        validate={(v) => ({ never: checkWhole(v.never, 1), quiet: checkWhole(v.quiet, 1) })}
        onSave={(v) => saveColdLeads(studioId, Number(v.never), Number(v.quiet))}
      >
        {({ values, set, errors }) => (
          <div className={FIELD_GRID}>
            <NumberField
              label="Never replied" unit="days" value={values.never} onChange={(x) => set('never', x)} error={errors.never}
              hint="Days of silence before a lead you contacted, who never sent a single reply, counts as cold."
            />
            <NumberField
              label="Went quiet" unit="days" value={values.quiet} onChange={(x) => set('quiet', x)} error={errors.quiet}
              hint="Days with no activity before a lead who replied at least once counts as cold."
            />
          </div>
        )}
      </FormCard>

      <FormCard
        title="Timing"
        initial={{ firstDelay: String(s.firstMessageMinutes), aiDelay: String(s.aiReplySeconds), staffWindow: String(s.staffWindowMinutes) }}
        validate={(v) => ({ firstDelay: checkWhole(v.firstDelay, 0, 1440), aiDelay: checkWhole(v.aiDelay, 0, 300), staffWindow: checkWhole(v.staffWindow, 0, 60) })}
        onSave={(v) => saveTiming(studioId, Number(v.firstDelay), Number(v.aiDelay), Number(v.staffWindow))}
      >
        {({ values, set, errors }) => (
          <div className={FIELD_GRID}>
            <NumberField
              label="First message delay" unit="minutes" value={values.firstDelay} onChange={(x) => set('firstDelay', x)} error={errors.firstDelay}
              hint="How long to wait before the first message to a new lead, for example right after you connect WhatsApp. 0 sends straight away. Up to 1440 (24 hours)."
            />
            <NumberField
              label="AI reply delay" unit="seconds" value={values.aiDelay} onChange={(x) => set('aiDelay', x)} error={errors.aiDelay}
              hint="How long the AI waits before replying in a conversation that has already started. Separate from the first message delay. 0 replies instantly."
            />
            <NumberField
              label="Staff-active window" unit="minutes" value={values.staffWindow} onChange={(x) => set('staffWindow', x)} error={errors.staffWindow}
              hint="After a team member replies in a conversation, the AI stays silent for this long so it never interrupts them. 0 lets the AI reply straight after your team."
            />
          </div>
        )}
      </FormCard>

      <FormCard
        title="AI hours"
        initial={s.aiHours}
        validate={(v) => ({ timezone: v.timezone ? undefined : 'Choose a time zone.' })}
        onSave={(v) => saveAiHours(studioId, v.enabled, v.start, v.end, v.timezone)}
      >
        {({ values, set, errors }) => (
          <>
            <SwitchRow
              title="Restrict AI to set hours"
              description="Off by default, so the AI replies at any time. Turn it on to let the AI auto-reply only during the hours below. Outside them, conversations are handed off to your team."
              checked={values.enabled}
              onChange={(next) => set('enabled', next)}
            />
            <div className={FIELD_GRID}>
              <Field label="Start time" hint="The AI starts auto-replying at this time each day.">
                {(id, describedBy) => (
                  <Select id={id} aria-describedby={describedBy} fieldSize="dense" value={values.start} onChange={(e) => set('start', e.target.value)}>
                    {times.map((t) => <option key={t} value={t}>{t}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="End time" hint="The AI stops at this time each day. An end time earlier than the start counts as overnight, for example 22:00 to 02:00.">
                {(id, describedBy) => (
                  <Select id={id} aria-describedby={describedBy} fieldSize="dense" value={values.end} onChange={(e) => set('end', e.target.value)}>
                    {times.map((t) => <option key={t} value={t}>{t}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Time zone" hint="The start and end times are read in this time zone." error={errors.timezone}>
                {(id) => (
                  <Combobox
                    id={id} label="Time zone" items={zones} value={values.timezone || null} onChange={(z) => set('timezone', z)}
                    size="toolbar" className="h-9 w-full min-w-0 text-[14px] font-normal" placeholder="Choose a time zone" searchPlaceholder="Search time zones"
                  />
                )}
              </Field>
            </div>
          </>
        )}
      </FormCard>
    </div>
  );
}
