'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { Tabs } from '@/components/ui/Tabs';
import { Tooltip } from '@/components/ui/Tooltip';
import { formatDateTime, relativeTime } from '@/lib/datetime';
import { cn } from '@/lib/cn';
import type { PlatformAlert } from '../ai-provider-actions';
import { LoadBox } from '../LoadBox';
import { alertKindLabel, alertTitle } from './alertTitle';
import { EMPTY_TEXT, durationText, statusFrom, type AlertStatus } from './logic';

export const PAGE_SIZE = 10;

/** "4d ago" for the short forms `relativeTime` gives ("now" and plain dates stay as they are). */
const ago = (iso: string) => { const r = relativeTime(iso); return /^\d+[mhd]$/.test(r) ? `${r} ago` : r; };

function Started({ iso }: { iso: string }) {
  return (
    <Tooltip label={formatDateTime(iso)}>
      {/* focusable, so the exact time is there from the keyboard too */}
      <time dateTime={iso} tabIndex={0} suppressHydrationWarning className="cursor-default whitespace-nowrap rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/30">{ago(iso)}</time>
    </Tooltip>
  );
}

const CARD = 'rounded-[14px] border border-[var(--border-default)] bg-white p-5 shadow-card dark:bg-zinc-900';

export function AlertHistory({ alerts, businesses }: {
  /** `null`: they couldn't be loaded. */
  alerts: PlatformAlert[] | null;
  /** Business names by id, for the Business column. */
  businesses: Record<string, string>;
}) {
  const params = useSearchParams();
  const sorted = [...(alerts ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const open = sorted.filter((a) => !a.resolvedAt);
  const resolved = sorted.filter((a) => a.resolvedAt);
  const status = statusFrom(params.get('status'), open.length);
  const shown = status === 'open' ? open : status === 'resolved' ? resolved : sorted;
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(Number(params.get('page'))) || 1), pages);
  const rows = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Filtering is instant (everything is already here); the address keeps the choice, so it survives a reload and can be linked.
  function choose(next: AlertStatus) {
    const q = new URLSearchParams(params.toString());
    q.set('status', next);
    q.delete('page');
    window.history.replaceState(null, '', `?${q}`);
  }

  const name = (a: PlatformAlert) => (a.studioId ? businesses[a.studioId] : undefined);
  const business = (a: PlatformAlert) => {
    if (!a.studioId) return <span className="text-[var(--text-secondary)]">All businesses</span>;
    return name(a) ? <Link href={`/admin/studios/${a.studioId}`} className="block truncate hover:underline">{name(a)}</Link> : <span className="text-[var(--text-secondary)]">—</span>;
  };
  const head = 'h-9 pr-3 text-left text-[14px] font-normal text-[var(--text-secondary)]';

  return (
    <section aria-labelledby="alert-history" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 id="alert-history" className="font-display text-[22px] font-normal leading-6 tracking-[-0.01em] text-site-ink2 dark:text-zinc-100">Alert history</h3>
        <Link href="/admin/llm-monitoring" className="inline-flex h-8 items-center gap-1.5 rounded-full text-[14px] font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink2/30 dark:text-zinc-100">
          LLM monitor <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {!alerts ? (
        <div className="mt-3"><LoadBox message="Couldn’t load the alerts. Try again." /></div>
      ) : (
        <>
          <Tabs<AlertStatus> className="mt-3" label="Alert status" value={status} onChange={choose}
            items={[{ key: 'open', label: 'Open', count: open.length }, { key: 'resolved', label: 'Resolved', count: resolved.length }, { key: 'all', label: 'All', count: sorted.length }]} />

          {shown.length === 0 ? (
            <p className="mt-3 border-t border-[var(--border-default)] px-3 py-10 text-center text-[14px] text-[var(--text-secondary)]">{EMPTY_TEXT[status]}</p>
          ) : (
            <table className="mt-3 w-full table-fixed border-collapse text-[14px] text-[var(--text-primary)]">
              <thead>
                <tr>
                  <th scope="col" className={cn(head, 'sm:w-[40%]')}>Alert</th>
                  <th scope="col" className={cn(head, 'hidden sm:table-cell sm:w-[24%]')}>Business</th>
                  <th scope="col" className={cn(head, 'hidden sm:table-cell sm:w-[14%]')}>Started</th>
                  <th scope="col" className={cn(head, 'w-[92px] pr-0 sm:w-[22%]')}>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const title = alertTitle(a);
                  const lasted = a.resolvedAt ? durationText(a.createdAt, a.resolvedAt) : '';
                  return (
                    <tr key={a.id} className="h-[52px] border-t border-[var(--border-default)]">
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-3">
                          <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', a.resolvedAt ? 'bg-zinc-300 dark:bg-zinc-600' : 'bg-site-pulse')} />
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium leading-[18px] [overflow-wrap:anywhere]">{title}</p>
                            <p className="text-[13px] leading-4 text-[var(--text-secondary)]">{alertKindLabel(a.kind)}</p>
                            {/* on a phone the two middle columns fold in here */}
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[13px] leading-4 text-[var(--text-secondary)] sm:hidden">
                              <span>{name(a) ?? (a.studioId ? '—' : 'All businesses')}</span><span aria-hidden="true">·</span><Started iso={a.createdAt} />
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden pr-3 sm:table-cell">{business(a)}</td>
                      <td className="hidden pr-3 text-[var(--text-secondary)] sm:table-cell"><Started iso={a.createdAt} /></td>
                      <td>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {a.resolvedAt
                            ? <Badge size="md" tone="mint" className="bg-[#E2F3E6]">Resolved</Badge>
                            : <Badge size="md" tone="blush" className="text-rose-700">Open</Badge>}
                          {lasted && <span className="whitespace-nowrap text-[13px] text-[var(--text-secondary)]">after {lasted}</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {shown.length > PAGE_SIZE && <Pagination total={shown.length} pageSize={PAGE_SIZE} page={page} />}
        </>
      )}
    </section>
  );
}
