'use client';

import { cn } from '@/lib/cn';
import { useLeadSelection, type LeadMeta } from './LeadSelectionContext';

// Unpositioned on purpose: the Leads list (row) and Pipeline board (card) need the checkbox in different spots, so each
// caller wraps this in its own positioned element. The Pipeline's card shows it on hover (the default); the Leads table
// passes `alwaysVisible` so it also works on touch, and `meta` so the bulk bar can name the lead later.
export function LeadRowCheckbox({ leadId, label = 'Select lead', meta, alwaysVisible }: { leadId: string; label?: string; meta?: LeadMeta; alwaysVisible?: boolean }) {
  const { selected, toggle } = useLeadSelection();
  const checked = selected.has(leadId);

  return (
    <label
      className={cn('-m-2 grid cursor-pointer place-items-center p-2 transition-opacity', !alwaysVisible && !checked && 'opacity-0 group-hover/row:opacity-100 group-hover:opacity-100')}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={() => toggle(leadId, meta)}
        className="h-4 w-4 cursor-pointer accent-site-ink2"
      />
    </label>
  );
}
