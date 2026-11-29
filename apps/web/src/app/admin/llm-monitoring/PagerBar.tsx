'use client';

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { cn } from '@/lib/cn';

/** 1 2 3 4 … 20 · 1 … 4 5 6 … 20 · 1 … 17 18 19 20: first and last, the current page with a neighbour each side, and at the ends a few more so every page is a click away. */
export function pageWindow(page: number, count: number): (number | '…')[] {
  const keep = new Set([1, count, page - 1, page, page + 1]);
  if (page <= 3) for (let n = 1; n <= 4; n++) keep.add(n);
  if (page >= count - 2) for (let n = count - 3; n <= count; n++) keep.add(n);
  const sorted = [...keep].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  sorted.forEach((n, i) => { if (i && n - sorted[i - 1]! > 1) out.push('…'); out.push(n); });
  return out;
}

const btn = 'grid h-8 min-w-8 place-items-center rounded-full px-1 text-[13px] tabular-nums text-site-ink transition-colors hover:bg-site-ink/[0.06] disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30';

/** First / previous / numbered / next / last, with a "Showing a–b of n" line. */
export function PagerBar({ page, pageSize, total, onPage, noun }: { page: number; pageSize: number; total: number; onPage: (p: number) => void; noun: string }) {
  const count = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0, to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3 text-[13px] text-site-ink/60">
      <span>Showing {from}–{to} of {total} {noun}</span>
      {count > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-0.5">
          <button type="button" className={btn} aria-label="First page" disabled={page <= 1} onClick={() => onPage(1)}><ChevronsLeft className="h-4 w-4" /></button>
          <button type="button" className={btn} aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="h-4 w-4" /></button>
          {pageWindow(page, count).map((n, i) => n === '…'
            ? <span key={`gap-${i}`} className="grid h-8 w-6 place-items-center text-site-ink/45" aria-hidden="true">…</span>
            : <button key={n} type="button" aria-label={`Page ${n}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}
                className={cn(btn, n === page && 'bg-site-ink text-white hover:bg-site-ink')}>{n}</button>)}
          <button type="button" className={btn} aria-label="Next page" disabled={page >= count} onClick={() => onPage(page + 1)}><ChevronRight className="h-4 w-4" /></button>
          <button type="button" className={btn} aria-label="Last page" disabled={page >= count} onClick={() => onPage(count)}><ChevronsRight className="h-4 w-4" /></button>
        </nav>
      )}
    </div>
  );
}
