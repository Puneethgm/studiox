'use client';

import { useEffect, useRef } from 'react';
import { useLeadSelection, type LeadMeta } from './LeadSelectionContext';

// Ticks every lead on the page being shown (which already respects the status, search and filters), or unticks them.
// Leads ticked on other pages stay ticked either way. Tri-state: some of the page is ticked = the "mixed" dash.
export function SelectAllCheckbox({ leads }: { leads: { id: string; meta: LeadMeta }[] }) {
  const { selected, setMany } = useLeadSelection();
  const ref = useRef<HTMLInputElement>(null);
  const ticked = leads.filter((l) => selected.has(l.id)).length;
  const all = leads.length > 0 && ticked === leads.length;

  useEffect(() => { if (ref.current) ref.current.indeterminate = ticked > 0 && !all; }, [ticked, all]);

  return (
    <label className="-m-2 grid cursor-pointer place-items-center p-2">
      <input
        ref={ref}
        type="checkbox"
        aria-label={all ? 'Unselect all leads on this page' : 'Select all leads on this page'}
        checked={all}
        disabled={leads.length === 0}
        onChange={() => setMany(leads, !all)}
        className="h-4 w-4 cursor-pointer accent-site-ink2"
      />
    </label>
  );
}
