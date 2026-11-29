'use client';

import { createContext, useContext, useState, useCallback, useMemo, type ReactNode } from 'react';

// Checkbox-selection state shared by the Leads table and Pipeline board and the bulk "Turn on AI" bar. The page above it is a
// server component (data, paging and filters come from the URL), so this only tracks which lead ids are ticked. It lives above
// the list, so a ticked row stays ticked across paging, sorting and the 5-second refresh.
//
// `meta` is what the bulk bar needs to know about a ticked lead that may no longer be on screen (its name, and whether
// "Do not disturb" is on). Callers that only know the id (the Pipeline's checkbox) just leave it out.
export interface LeadMeta { name: string; dnd: boolean }

interface LeadSelectionState {
  selected: Set<string>;
  meta: ReadonlyMap<string, LeadMeta>;
  toggle: (id: string, meta?: LeadMeta) => void;
  /** Tick or untick several at once (the header's "select all on this page"). */
  setMany: (items: { id: string; meta?: LeadMeta }[], on: boolean) => void;
  /** Forget these ids (the leads were deleted). */
  remove: (ids: string[]) => void;
  clear: () => void;
}

const LeadSelectionContext = createContext<LeadSelectionState | null>(null);

export function LeadSelectionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ selected: Set<string>; meta: Map<string, LeadMeta> }>({ selected: new Set(), meta: new Map() });

  const update = useCallback((fn: (selected: Set<string>, meta: Map<string, LeadMeta>) => void) => {
    setState((prev) => {
      const next = { selected: new Set(prev.selected), meta: new Map(prev.meta) };
      fn(next.selected, next.meta);
      return next;
    });
  }, []);

  const toggle = useCallback((id: string, meta?: LeadMeta) => update((sel, m) => {
    if (sel.delete(id)) m.delete(id);
    else { sel.add(id); if (meta) m.set(id, meta); }
  }), [update]);
  const setMany = useCallback((items: { id: string; meta?: LeadMeta }[], on: boolean) => update((sel, m) => {
    for (const { id, meta } of items) {
      if (on) { sel.add(id); if (meta) m.set(id, meta); } else { sel.delete(id); m.delete(id); }
    }
  }), [update]);
  const remove = useCallback((ids: string[]) => update((sel, m) => { for (const id of ids) { sel.delete(id); m.delete(id); } }), [update]);
  const clear = useCallback(() => setState({ selected: new Set(), meta: new Map() }), []);

  const value = useMemo(() => ({ selected: state.selected, meta: state.meta, toggle, setMany, remove, clear }), [state, toggle, setMany, remove, clear]);
  return <LeadSelectionContext.Provider value={value}>{children}</LeadSelectionContext.Provider>;
}

export function useLeadSelection(): LeadSelectionState {
  const ctx = useContext(LeadSelectionContext);
  if (!ctx) throw new Error('useLeadSelection must be used within LeadSelectionProvider');
  return ctx;
}
