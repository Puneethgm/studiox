'use client';

// One follow-up step as a plain card: "Step n", move up / down and delete on the right; the wait (a whole number and a unit); and the
// message, either typed (with placeholder chips) or a saved template (its current text, read-only).
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { Textarea } from '@/components/ui/Textarea';
import { Tooltip } from '@/components/ui/Tooltip';
import { TokenChips, useTokenInsert } from '@/components/messages/TokenChips';
import { FOLLOWUP_TOKENS } from '@/components/messages/tokens';
import type { MessageTemplate } from '@/lib/types';
import { UNITS, waitSummary, type Draft, type StepErrors, type Unit } from './logic';
import { TemplatePicker } from './TemplatePicker';

const ICON = '[&>svg]:h-[18px] [&>svg]:w-[18px]';
const NO_TEMPLATES = 'No templates yet. Create one in the Inbox under Snippets.';

function Act({ label, tip, tone, disabled, id, onClick, children }: { label: string; tip: string; tone?: 'danger'; disabled?: boolean; id?: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip label={tip}>
      <span className="inline-flex">
        <IconButton id={id} size="md" tone={tone} label={label} title={undefined} disabled={disabled} onClick={onClick} className={ICON}>{children}</IconButton>
      </span>
    </Tooltip>
  );
}

const ErrorLine = ({ id, text }: { id: string; text: string }) => <p id={id} role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">{text}</p>;

export function FollowupStepCard({ draft, index, count, errors, showMessageError, earlier, templates, templatesError, onChange, onMove, onDelete }: {
  draft: Draft; index: number; count: number; errors: StepErrors;
  /** The "nothing to send" error shows once Save has been tried. */
  showMessageError: boolean;
  /** This step is set to go out before the one above it. */
  earlier: boolean;
  templates: MessageTemplate[]; templatesError: boolean;
  onChange: (patch: Partial<Draft>) => void;
  onMove: (dir: 'up' | 'down') => void;
  onDelete: () => void;
}) {
  const n = index + 1;
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = useTokenInsert(ref, draft.message, (message) => onChange({ message }));
  const picked = draft.templateId ? templates.find((t) => t.id === draft.templateId) : undefined;
  const msgError = showMessageError ? errors.message : null;
  const noTemplates = templates.length === 0;
  const summary = waitSummary(draft);

  return (
    <Card
      title={`Step ${n}`} serifTitle
      action={
        <div className="-my-1 flex items-center gap-0.5">
          <Act id={`${draft.key}-up`} label={`Move step ${n} up`} tip="Move up" disabled={index === 0} onClick={() => onMove('up')}><ArrowUp /></Act>
          <Act id={`${draft.key}-down`} label={`Move step ${n} down`} tip="Move down" disabled={index === count - 1} onClick={() => onMove('down')}><ArrowDown /></Act>
          <Act label={`Delete step ${n}`} tip="Delete step" tone="danger" onClick={onDelete}><Trash2 /></Act>
        </div>
      }
    >
      <div className="space-y-5">
        <Field
          label="Wait" error={errors.wait ?? undefined}
          hint={summary ? <>{summary}, not after the previous step.{earlier && <> That is earlier than step {n - 1}, so this one goes out first.</>}</> : 'Counted from the greeting, not from the previous step.'}
        >
          {(id, describedBy) => (
            <div className="flex gap-2">
              <Input
                id={id} data-step-wait={draft.key} aria-describedby={describedBy} type="number" inputMode="numeric" min={1} step={1} invalid={!!errors.wait}
                className="w-24 text-[15px]" value={draft.value} onChange={(e) => onChange({ value: e.target.value })}
              />
              <Select aria-label={`Step ${n} wait unit`} className="w-36 text-[15px]" value={draft.unit} onChange={(e) => onChange({ unit: e.target.value as Unit })}>
                {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
              </Select>
            </div>
          )}
        </Field>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={`${draft.key}-msg`} className="text-[14px] font-medium text-[var(--text-primary)]">Message</label>
            <Tabs<'message' | 'template'>
              size="sm" label={`Step ${n} message source`} value={draft.mode} onChange={(mode) => onChange({ mode })}
              items={[
                { key: 'message', label: 'Write a message' },
                { key: 'template', label: 'Use a template', disabled: noTemplates && draft.mode !== 'template', title: noTemplates ? (templatesError ? 'Couldn’t load your templates.' : NO_TEMPLATES) : undefined },
              ]}
            />
          </div>

          {draft.mode === 'message' ? (
            <>
              <Textarea
                id={`${draft.key}-msg`} ref={ref} rows={4} className="resize-y text-[15px]" invalid={!!msgError} aria-describedby={msgError ? `${draft.key}-msg-err` : undefined}
                placeholder="e.g. Still thinking it over? Reply any time and we’ll help."
                value={draft.message} onChange={(e) => onChange({ message: e.target.value })}
              />
              <TokenChips tokens={FOLLOWUP_TOKENS} onInsert={insert} className="mt-2.5" />
              {msgError && <ErrorLine id={`${draft.key}-msg-err`} text={msgError} />}
            </>
          ) : noTemplates ? (
            <p id={`${draft.key}-msg-err`} className="text-[14px] leading-5 text-site-ink/60">{templatesError ? 'Couldn’t load your templates. Reload the page to try again.' : NO_TEMPLATES}</p>
          ) : (
            <>
              <TemplatePicker
                id={`${draft.key}-msg`} label={`Step ${n} template`} templates={templates} value={draft.templateId} invalid={!!msgError}
                describedBy={msgError ? `${draft.key}-msg-err` : undefined} onChange={(templateId) => onChange({ templateId })}
              />
              {msgError && <ErrorLine id={`${draft.key}-msg-err`} text={msgError} />}
              {draft.templateId && (
                <div className="mt-3">
                  <p className="whitespace-pre-wrap rounded-[12px] border border-[var(--border-default)] bg-site-ink/[.03] px-3.5 py-2.5 text-[15px] leading-6 text-site-ink2">
                    {picked ? picked.body : draft.message || 'This template is no longer available.'}
                  </p>
                  <p className="mt-1.5 text-[13px] leading-5 text-site-ink/60">
                    {picked ? 'Uses the latest version of this template.' : 'This template was deleted, so the saved text above is sent instead. Choose another template, or write a message.'}
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
