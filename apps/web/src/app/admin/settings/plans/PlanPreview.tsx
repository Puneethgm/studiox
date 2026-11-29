'use client';

import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';
import { perText, priceText, type Draft } from './logic';

const SHOWN = 4;

/**
 * One plan as customers see it, and the way to pick it for editing. Everything above the features has a fixed height
 * (the "was" line is reserved even when empty), so names, prices, descriptions and first ticks line up across the cards.
 */
export function PlanPreview({ draft, selected, edited, was, invalid, onSelect }: {
  draft: Draft;
  selected: boolean;
  edited: boolean;
  /** The saved price, when this one differs. */
  was: string | null;
  /** A field on this plan needs fixing (shown once its message may show). */
  invalid: boolean;
  onSelect: () => void;
}) {
  const name = draft.name.trim() || 'New plan';
  const more = draft.features.length - SHOWN;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${name}, ${priceText(draft.price)} ${perText(draft.cycle)}${draft.highlight ? ', most popular' : ''}${invalid ? ', needs a fix' : edited ? ', edited' : ''}`}
      onClick={onSelect}
      className={cn(
        'flex h-full min-w-0 flex-col rounded-[14px] border bg-white p-4 text-left shadow-card outline-none transition-[border-color,box-shadow] focus-visible:ring-4 focus-visible:ring-site-ink2/20 dark:bg-zinc-900',
        selected ? 'border-site-ink2 ring-1 ring-site-ink2 dark:border-white dark:ring-white' : 'border-[var(--border-default)] hover:border-zinc-300',
      )}
    >
      <span data-row="name" className="flex h-6 w-full items-center justify-between gap-2">
        <span className="min-w-0 truncate font-display text-[18px] leading-6 tracking-[-0.01em] text-site-ink2 dark:text-zinc-100">{name}</span>
        {draft.highlight && <span className="shrink-0 rounded-full bg-[#CFEBD6] px-2 text-[11px] font-medium leading-[22px] text-site-ink2">Most popular</span>}
      </span>

      <span data-row="price" className="mt-2 flex h-9 w-full items-baseline gap-1 whitespace-nowrap">
        <span className="text-[28px] font-semibold leading-9 tracking-[-0.01em] tabular-nums text-site-ink2 dark:text-white">{priceText(draft.price)}</span>
        <span className="text-[13px] text-[var(--text-secondary)]">{perText(draft.cycle)}</span>
        {(edited || invalid) && (
          <span className={cn('ml-1 flex min-w-0 items-center gap-1 text-[12px]', invalid ? 'text-red-600' : 'text-[var(--text-secondary)]')}>
            <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', invalid ? 'bg-red-500' : 'bg-zinc-400')} />
            <span className="truncate">{invalid ? 'Check' : 'Edited'}</span>
          </span>
        )}
      </span>
      <span data-row="was" className="block h-4 text-[12px] leading-4 tabular-nums text-[var(--text-secondary)]">{was && `was ${was}`}</span>

      <span data-row="description" className="mt-2 block h-[60px] w-full">
        <span className="line-clamp-3 text-[13px] leading-5 text-[var(--text-secondary)]">{draft.description}</span>
      </span>

      <span aria-hidden="true" className="my-3 block h-px w-full bg-[var(--border-default)]" />

      <span data-row="features" className="flex w-full flex-col gap-1.5">
        {draft.features.slice(0, SHOWN).map((f) => (
          <span key={f.id} className="flex h-5 w-full items-center gap-2 text-[13px] leading-5 text-site-ink2 dark:text-zinc-200">
            <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 truncate">{f.text}</span>
          </span>
        ))}
      </span>
      <span data-row="more" className="mt-2 block h-4 text-[12px] leading-4 text-[var(--text-secondary)]">{more > 0 && `+${more} more`}</span>
    </button>
  );
}
