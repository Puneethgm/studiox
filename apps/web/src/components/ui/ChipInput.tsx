'use client';

// Words as chips (New campaign's chip input, screen 19, as a shared component). Enter or a comma adds the typed one, pasting lines or
// commas adds several, ✕ removes, Backspace on an empty box removes the last, a repeat is ignored and the chip it repeats shakes.
// Anything still typed is added when the box loses focus, so it can't be lost on save. The typed text is lifted (`pending`) so it can
// count as unsaved input. The box has the border; the input sits after the last chip and only wraps when there is no room left.
// New campaign's PlanChips still has its own copy; it can switch to this one.
import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function ChipInput({ id, chips, onAdd, onRemove, pending, onPending, placeholder, invalid, describedBy }: {
  id: string;
  /** In order. `icon` goes before the word. */
  chips: { text: string; icon?: ReactNode }[];
  /** Add what was typed or pasted (it may hold commas and line breaks); answer with the chips it repeated, so they shake. */
  onAdd: (typed: string) => string[];
  onRemove: (text: string) => void;
  pending: string; onPending: (v: string) => void;
  placeholder?: string; invalid?: boolean; describedBy?: string;
}) {
  const els = useRef(new Map<string, HTMLSpanElement>());
  const input = useRef<HTMLInputElement>(null);

  function shake(el: HTMLElement | undefined) {
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([0, -4, 4, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 280 });
  }
  function commit(typed: string) {
    const repeats = onAdd(typed);
    onPending('');
    // After the render, in case the repeated chip was just redrawn.
    if (repeats.length) requestAnimationFrame(() => repeats.forEach((r) => shake(els.current.get(r))));
  }

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); input.current?.focus(); } }}
      className={cn(
        'flex min-h-9 cursor-text flex-wrap items-center gap-1.5 rounded-[12px] border bg-white px-1.5 py-[5px] transition-[border-color,box-shadow] duration-200',
        invalid
          ? 'border-red-500 focus-within:ring-4 focus-within:ring-red-500/15'
          : 'border-[var(--border-default)] hover:border-zinc-300 focus-within:border-site-ink2 focus-within:ring-4 focus-within:ring-site-ink2/[.06]',
      )}
    >
      {chips.map((c) => (
        <span key={c.text} ref={(el) => { if (el) els.current.set(c.text, el); else els.current.delete(c.text); }} className="inline-flex h-6 max-w-full items-center gap-1 rounded-full bg-site-ink/[.07] pl-2.5 pr-1 text-[12px] text-site-ink2">
          {c.icon}
          <span className="truncate">{c.text}</span>
          <button type="button" aria-label={`Remove ${c.text}`} onClick={() => onRemove(c.text)} className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-site-ink/60 hover:bg-site-ink/10 hover:text-site-ink">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        ref={input}
        id={id}
        value={pending}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        enterKeyHint="enter"
        onChange={(e) => { const v = e.target.value; if (/[,\n]/.test(v)) commit(v); else onPending(v); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return; // Chinese / Japanese input: Enter picks a character
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (pending.trim()) commit(pending); }
          else if (e.key === 'Backspace' && !pending && chips.length) { e.preventDefault(); onRemove(chips[chips.length - 1]!.text); }
        }}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text');
          if (/[\r\n,]/.test(pasted)) { e.preventDefault(); commit(pending + pasted); }
        }}
        onBlur={() => { if (pending.trim()) commit(pending); }}
        className="h-6 min-w-[108px] flex-1 border-0 bg-transparent px-1.5 text-[14px] text-site-ink2 outline-none placeholder:text-zinc-400"
      />
    </div>
  );
}
