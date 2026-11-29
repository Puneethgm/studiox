'use client';

import { useId } from 'react';
import { Switch } from '@/components/ui/Switch';
import { cn } from '@/lib/cn';

/** A switch row like SwitchRow (14px title, 13px grey line, switch on the right) that can also be disabled. */
export function ToggleRow({ title, description, checked, onChange, disabled }: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <label htmlFor={id} className={cn('min-w-0', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
        <span className="block text-[15px] font-medium text-[var(--text-primary)]">{title}</span>
        <span className="mt-0.5 block text-[14px] leading-snug text-[var(--text-secondary)]">{description}</span>
      </label>
      <Switch id={id} checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

/**
 * Turns a failed Server Action result into one message for the card plus a message per field it names. The API's `error`
 * is often just "validation failed"; the useful part is in `details` ({ spreadsheetId: "required" }).
 */
export function failureOf(res: { error?: string; code?: string; details?: Record<string, string> }, fields: readonly string[]) {
  if (res.code === 'unauthorized') {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    return { error: 'Your session has ended. Taking you to sign in…', fieldErrors: {} as Record<string, string> };
  }
  const fieldErrors: Record<string, string> = {};
  const other: string[] = [];
  for (const [key, message] of Object.entries(res.details ?? {})) {
    if (fields.includes(key)) fieldErrors[key] = message.charAt(0).toUpperCase() + message.slice(1);
    else other.push(`${key}: ${message}`);
  }
  const error = other[0] ?? (Object.keys(fieldErrors).length ? 'Check the fields marked in red.' : !res.error || /^HTTP \d+$/.test(res.error) ? 'Couldn’t save. Try again.' : res.error);
  return { error, fieldErrors };
}

export const NETWORK_ERROR = 'Couldn’t reach the server. Check your connection and try again.';

/** First six and last six characters of a long spreadsheet ID. */
export const shortId = (id = '') => (id.length > 14 ? `${id.slice(0, 6)}…${id.slice(-6)}` : id);
