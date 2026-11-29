'use client';

import { Plus } from 'lucide-react';
import type { RefObject } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import type { MessageToken } from './tokens';

/** Put `text` into `value` at the textarea's cursor (or replace its selection); returns the new value and where the cursor should land. */
export function insertAtCursor(el: HTMLTextAreaElement | null, value: string, text: string): { value: string; caret: number } {
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? value.length;
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length };
}

/**
 * Chips under a message textarea that insert a placeholder at the cursor. Each has a tooltip saying what it becomes.
 * Wire it with `useTokenInsert` (below) or call `insertAtCursor` yourself.
 */
export function TokenChips({ tokens, onInsert, disabled, className, plus }: {
  tokens: MessageToken[]; onInsert: (token: string) => void; disabled?: boolean; className?: string;
  /** "+ First name" on each chip, instead of one "Insert" label before them. */
  plus?: boolean;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {!plus && <span className="mr-1 text-[13px] text-site-ink/60">Insert</span>}
      {tokens.map((t) => (
        <Tooltip key={t.token} label={t.hint}>
          <button
            type="button"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()} // keep the cursor in the textarea
            onClick={() => onInsert(t.token)}
            aria-label={plus ? `Insert ${t.label}` : undefined}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-default)] bg-white px-3 text-[13px] font-medium text-site-ink2 outline-none transition-colors hover:bg-site-ink/[.04] focus-visible:ring-2 focus-visible:ring-site-ink/30 disabled:opacity-50"
          >
            {plus && <Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            {t.label}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

/** `onInsert` for TokenChips: inserts at the cursor of `ref`, calls `setValue`, and puts the cursor after the token. */
export function useTokenInsert(ref: RefObject<HTMLTextAreaElement | null>, value: string, setValue: (v: string) => void) {
  return (token: string) => {
    const el = ref.current;
    const next = insertAtCursor(el, value, token);
    setValue(next.value);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); });
  };
}
