// Pure helpers of the Follow-ups editor (no React): the draft a step is edited as, its checks, and the request it is saved as.
import type { FollowupStep } from '@/lib/types';

export type Unit = 'minutes' | 'hours' | 'days';
export const UNITS: { value: Unit; label: string; minutes: number }[] = [
  { value: 'minutes', label: 'Minutes', minutes: 1 },
  { value: 'hours', label: 'Hours', minutes: 60 },
  { value: 'days', label: 'Days', minutes: 1440 },
];
const PER_UNIT: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };

/** A step while it is edited. `value` is the typed text, so a blank or "0" can be told apart and shown as an error. */
export interface Draft {
  key: string;
  value: string;
  unit: Unit;
  mode: 'message' | 'template';
  message: string;
  templateId: string | null;
}

/** What a saved template looks like to this editor. */
export type TemplateLookup = Map<string, { id: string; name: string; body: string }>;

/** 60 → 1 hour, 1440 → 1 day, 90 → 90 minutes. A step linked to a template opens in template mode; its text stays as the fallback. */
export function fromServer(s: Pick<FollowupStep, 'delayMinutes' | 'messageTemplate' | 'templateId'>, key: string): Draft {
  const m = s.delayMinutes;
  const unit: Unit = m > 0 && m % 1440 === 0 ? 'days' : m > 0 && m % 60 === 0 ? 'hours' : 'minutes';
  return { key, value: String(m / PER_UNIT[unit]), unit, mode: s.templateId ? 'template' : 'message', message: s.messageTemplate ?? '', templateId: s.templateId ?? null };
}

export function newDraft(key: string): Draft {
  return { key, value: '1', unit: 'hours', mode: 'message', message: '', templateId: null };
}

/** The wait's error text, or null. Whole numbers, 1 or more. */
export function waitError(value: string): string | null {
  const t = value.trim();
  const n = Number(t);
  if (t === '' || !Number.isFinite(n) || n < 1) return 'Enter 1 or more';
  if (!Number.isInteger(n)) return 'Enter a whole number';
  return null;
}

export function toMinutes(d: Pick<Draft, 'value' | 'unit'>): number | null {
  return waitError(d.value) ? null : Number(d.value.trim()) * PER_UNIT[d.unit];
}

export interface StepErrors { wait: string | null; message: string | null }

/** `message` is only ever set for a step with nothing to send; the editor shows it once Save has been tried. */
export function stepErrors(d: Draft): StepErrors {
  const wait = waitError(d.value);
  if (d.mode === 'template') return { wait, message: d.templateId ? null : 'Choose a template.' };
  return { wait, message: d.message.trim() ? null : 'Write a message, or use a template.' };
}

/** One line under the wait: "Sent 1 hour after the greeting". Empty while the wait is invalid. */
export function waitSummary(d: Pick<Draft, 'value' | 'unit'>): string {
  if (waitError(d.value)) return '';
  const n = Number(d.value.trim());
  const unit = n === 1 ? d.unit.slice(0, -1) : d.unit;
  return `Sent ${n.toLocaleString('en-GB')} ${unit} after the greeting`;
}

/** True when this step is set to go out before the one above it (the order is the list order, the times are from the greeting). */
export function sendsEarlierThanPrevious(steps: Draft[], i: number): boolean {
  const a = i > 0 ? toMinutes(steps[i - 1]!) : null;
  const b = toMinutes(steps[i]!);
  return a !== null && b !== null && b < a;
}

/**
 * The request body's step. A template step sends the template's current text as its fallback (the API sends the template's own
 * text, and uses this one only if the template is later deleted).
 */
export function toPayload(d: Draft, templates: TemplateLookup): { delayMinutes: number; messageTemplate: string; templateId: string | null } {
  const delayMinutes = toMinutes(d);
  if (delayMinutes === null) throw new Error('The wait is not valid.');
  if (d.mode === 'template' && d.templateId) return { delayMinutes, messageTemplate: templates.get(d.templateId)?.body ?? d.message, templateId: d.templateId };
  return { delayMinutes, messageTemplate: d.message, templateId: null };
}

/** A string that changes exactly when something the user can save changes (keys and the hidden half of the mode toggle don't count). */
export function snapshot(steps: Draft[]): string {
  return JSON.stringify(steps.map((d) => [d.value.trim(), d.unit, d.mode, d.mode === 'template' ? d.templateId : d.message]));
}
