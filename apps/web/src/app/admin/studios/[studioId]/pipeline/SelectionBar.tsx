'use client';

// The bar that floats at the bottom while cards are ticked: move them, turn AI on for them, or let go.
import { ChevronDown, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import type { LeadStatus } from '@/lib/types';
import { stageItems } from './LeadCard';

export function SelectionBar({ count, busy, onMove, onTurnOnAi, onClear }: { count: number; busy: boolean; onMove: (to: LeadStatus) => void; onTurnOnAi: () => void; onClear: () => void }) {
  if (count === 0) return null;
  return (
    <div role="toolbar" aria-label="Selected leads" className="fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-[16px] border border-[var(--border-default)] bg-white py-2 pl-4 pr-2 shadow-card-hover sm:gap-3 lg:left-[calc(50%+120px)]">
      <span className="whitespace-nowrap text-[14px] font-medium tabular-nums text-site-ink2" aria-live="polite">{count} selected</span>
      <span aria-hidden="true" className="hidden h-6 w-px bg-site-ink/10 sm:block" />
      <Menu
        label="Move selected leads to" align="start" items={stageItems(onMove)}
        trigger={<Button variant="secondary" size="sm" disabled={busy} rightIcon={<ChevronDown className="h-4 w-4" />}>Move to</Button>}
      />
      <Button size="sm" disabled={busy} onClick={onTurnOnAi} leftIcon={<Sparkles className="h-4 w-4" />}>Turn on AI</Button>
      <IconButton size="md" label="Clear selection" onClick={onClear}><X /></IconButton>
    </div>
  );
}
