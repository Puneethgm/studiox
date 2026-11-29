'use client';

// The one layout of the Scheduled, Quick replies and Tracked links tabs: a grey line, then one card with the toolbar on top,
// the table (stacked rows below 1024px) and "Showing 1–n of n". It follows the Leads table, at the 13px density scale.

import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { TextField } from '@/components/ui/Field';
import { cn } from '@/lib/cn';
import type { LoadState } from './model';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'right';
}

export function InboxTable<T>({ label, summary, search, actions, columns, grid, rows, total, rowKey, menu, stacked, state, onRetry, errorTitle, empty }: {
  /** The table's name for screen readers. */
  label: string;
  /** The grey line above the card. */
  summary: ReactNode;
  search: { value: string; onChange: (v: string) => void; placeholder: string };
  /** The toolbar's right side. */
  actions: ReactNode;
  columns: Column<T>[];
  /** The `lg:grid-cols-[…]` classes (written out in full for Tailwind), with a last 32px track for ⋯. */
  grid: string;
  /** The rows to show (after the search). */
  rows: T[];
  /** How many there are before the search. */
  total: number;
  rowKey: (row: T) => string | number;
  menu: (row: T) => ReactNode;
  /** The row below 1024px (its ⋯ is added beside it). */
  stacked: (row: T) => ReactNode;
  state: LoadState;
  onRetry: () => void;
  errorTitle: string;
  /** Shown instead of the table when there is nothing at all. */
  empty: { text: string; action?: ReactNode };
}) {
  const query = search.value.trim();
  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-site-paper">
      <div className="px-3 pb-6 pt-4 sm:px-6">
        <p className="min-h-5 px-1 text-[14px] leading-5 text-site-ink/70" role="status">{summary}</p>
        <div className="mt-3 overflow-hidden rounded-[16px] border border-[var(--border-default)] bg-white">
          <div className="flex flex-wrap items-center gap-2 px-3 py-3 sm:px-4">
            <TextField type="search" fieldSize="sm" shellClassName="w-full rounded-full sm:w-[340px]" placeholder={search.placeholder} aria-label={search.placeholder}
              value={search.value} onChange={(e) => search.onChange(e.target.value)}
              prefix={<Search className="ml-3 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />} />
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>
          </div>

          {state === 'loading' ? (
            <div className="border-t border-[var(--border-default)]" role="status" aria-label="Loading">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex h-12 animate-pulse items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-b-0 motion-reduce:animate-none">
                  <div className="h-7 w-7 rounded-full bg-site-ink/[.07]" />
                  <div className="h-3.5 w-36 rounded bg-site-ink/[.07]" />
                  <div className="hidden h-3.5 w-1/3 rounded bg-site-ink/[.05] sm:block" />
                  <div className="ml-auto h-5 w-20 rounded-full bg-site-ink/[.06]" />
                </div>
              ))}
            </div>
          ) : state === 'error' ? (
            <div className="border-t border-[var(--border-default)]"><ErrorState compact title={errorTitle} error={new Error('')} onRetry={onRetry} /></div>
          ) : total === 0 ? (
            <div className="flex flex-col items-center border-t border-[var(--border-default)] px-4 py-14 text-center">
              <p className="max-w-md text-[14px] leading-5 text-site-ink/70">{empty.text}</p>
              {empty.action && <div className="mt-4">{empty.action}</div>}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 border-t border-[var(--border-default)] px-4 py-10 text-center">
              <p className="break-all text-[14px] text-site-ink/70">No matches for “{query}”.</p>
              <Button size="sm" variant="secondary" onClick={() => search.onChange('')}>Clear search</Button>
            </div>
          ) : (
            <>
              <div role="table" aria-label={label} className="border-t border-[var(--border-default)]">
                <div role="row" className={cn('hidden items-center gap-x-3 border-b border-[var(--border-default)] px-4 py-2 text-[14px] leading-5 text-site-ink/60 lg:grid', grid)}>
                  {columns.map((c) => <span key={c.key} role="columnheader" className={cn('truncate', c.align === 'right' && 'text-right')}>{c.header}</span>)}
                  <span role="columnheader" className="sr-only">Actions</span>
                </div>
                {rows.map((row) => (
                  <div key={rowKey(row)} role="row" className="border-b border-[var(--border-default)] text-[15px] leading-5 text-site-ink2 transition-colors last:border-b-0 hover:bg-site-ink/[.025]">
                    <div role="cell" className="flex items-start gap-3 px-4 py-3 lg:hidden">
                      <div className="min-w-0 flex-1">{stacked(row)}</div>
                      <div className="-mr-1.5 -mt-1 shrink-0">{menu(row)}</div>
                    </div>
                    <div className={cn('hidden min-h-12 items-center gap-x-3 px-4 py-1 lg:grid', grid)}>
                      {columns.map((c) => <div key={c.key} role="cell" className={cn('min-w-0', c.align === 'right' && 'text-right')}>{c.cell(row)}</div>)}
                      <div role="cell" className="flex justify-end">{menu(row)}</div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="border-t border-[var(--border-default)] px-4 py-2.5 text-[13px] leading-4 text-site-ink/55">Showing 1–{rows.length} of {rows.length}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
