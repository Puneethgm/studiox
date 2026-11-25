'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';

// Search-by-name/slug/email lives in the global ⌘K command palette
// (CommandPaletteTrigger in AppShell.tsx, which also lists studios as
// results) instead of a page-local search box here. Status and AI-replies
// are grouped into one filter-icon button that opens a single panel
// (Flipkart-style: one "Filters" trigger, grouped checkbox sections),
// rather than two separate dropdown buttons sitting side by side.
const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

const AI_REPLIES_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

export function StudioFilters({
  status,
  aiReplies,
}: {
  status?: string;
  aiReplies?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  function setParam(key: string, next: string | undefined) {
    const params = new URLSearchParams(searchParams.toString());
    // Clicking an already-selected option clears it — each group behaves
    // as a single-select filter, not a toggle you can only turn on.
    if (next && params.get(key) !== next) params.set(key, next);
    else params.delete(key);
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  function clearAll() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('status');
    params.delete('aiReplies');
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  const activeCount = (status ? 1 : 0) + (aiReplies ? 1 : 0);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors',
          activeCount > 0
            ? 'border-transparent text-white'
            : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-zinc-300 dark:hover:border-zinc-600',
        )}
        style={activeCount > 0 ? { background: 'var(--accent, #7c3aed)' } : undefined}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        Filters
        {activeCount > 0 && (
          <span className="grid h-4 w-4 place-items-center rounded-full bg-white/25 text-[10px]">{activeCount}</span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 w-56 overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-lg [.glass_&]:border-white/10 [.glass_&]:bg-[var(--glass-fill-strong)] [.glass_&]:backdrop-blur-2xl">
          <FilterSection
            title="Status"
            options={STATUS_OPTIONS}
            value={status}
            onChange={(v) => setParam('status', v)}
          />
          <div className="h-px bg-[var(--border-default)]" />
          <FilterSection
            title="AI Replies"
            options={AI_REPLIES_OPTIONS}
            value={aiReplies}
            onChange={(v) => setParam('aiReplies', v)}
          />
          {activeCount > 0 && (
            <button
              type="button"
              onClick={clearAll}
              className="w-full border-t border-[var(--border-default)] px-4 py-2.5 text-left text-xs font-bold text-red-600 transition-colors hover:bg-red-500/5 dark:text-red-400"
            >
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function FilterSection({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: { value: string; label: string }[];
  value: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <div className="p-1">
      <div className="px-3 pb-1 pt-2 text-[10px] font-black uppercase tracking-[0.14em] text-[var(--text-secondary)]">{title}</div>
      {options.map((o) => {
        const selected = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
          >
            <span
              className={cn(
                'grid h-4 w-4 shrink-0 place-items-center rounded border',
                selected ? 'border-transparent' : 'border-[var(--border-default)]',
              )}
              style={selected ? { background: 'var(--accent, #7c3aed)' } : undefined}
            >
              {selected && <Check className="h-3 w-3 text-white" />}
            </span>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
