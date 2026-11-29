'use client';

import { forwardRef, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { addPlans } from './data';

/**
 * Plans or services as chips: Enter or comma adds the typed one, pasting lines or commas adds several, ✕ removes, Backspace on an
 * empty box removes the last. A repeat (any case) is ignored and the existing chip shakes. Anything still typed is added when the box
 * loses focus, so it can't be lost on submit. The typed text is lifted (`pending`) so it counts as unsaved input.
 */
export const PlanChips = forwardRef<HTMLInputElement, {
  id: string; plans: string[]; onChange: (plans: string[]) => void; pending: string; onPending: (v: string) => void; invalid?: boolean; describedBy?: string;
}>(function PlanChips({ id, plans, onChange, pending, onPending, invalid, describedBy }, ref) {
  const chips = useRef(new Map<string, HTMLSpanElement>());

  function shake(el: HTMLElement | undefined) {
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([0, -4, 4, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 280 });
  }
  function commit(text: string) {
    const { plans: next, repeats } = addPlans(plans, text);
    if (next.length !== plans.length) onChange(next);
    onPending('');
    repeats.forEach((r) => shake(chips.current.get(r)));
  }

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus(); } }}
      className={cn(
        'flex min-h-9 cursor-text flex-wrap items-center gap-1.5 rounded-[12px] border bg-white px-1.5 py-[5px] transition-[border-color,box-shadow] duration-200',
        invalid
          ? 'border-red-500 focus-within:ring-4 focus-within:ring-red-500/15'
          : 'border-[var(--border-default)] hover:border-zinc-300 focus-within:border-site-ink2 focus-within:ring-4 focus-within:ring-site-ink2/[.06]',
      )}
    >
      {plans.map((p) => (
        <span key={p} ref={(el) => { if (el) chips.current.set(p, el); else chips.current.delete(p); }} className="inline-flex h-6 max-w-full items-center gap-1 rounded-full bg-[#EFEDEA] pl-2.5 pr-1 text-[13px] text-site-ink2">
          <span className="truncate">{p}</span>
          <button type="button" aria-label={`Remove ${p}`} onClick={() => onChange(plans.filter((x) => x !== p))} className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-site-ink/60 hover:bg-site-ink/10 hover:text-site-ink">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        ref={ref}
        id={id}
        value={pending}
        placeholder="Add one and press Enter"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        enterKeyHint="enter"
        onChange={(e) => { const v = e.target.value; if (/[,\n]/.test(v)) commit(v); else onPending(v); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return; // Chinese / Japanese input: Enter picks a character
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (pending.trim()) commit(pending); }
          else if (e.key === 'Backspace' && !pending && plans.length) { e.preventDefault(); onChange(plans.slice(0, -1)); }
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text');
          if (/[\r\n,]/.test(text)) { e.preventDefault(); commit(pending + text); }
        }}
        onBlur={() => { if (pending.trim()) commit(pending); }}
        className="h-6 min-w-[170px] flex-1 border-0 bg-transparent px-1.5 text-[14px] text-site-ink2 outline-none placeholder:text-zinc-400"
      />
    </div>
  );
});
