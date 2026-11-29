'use client';

// The top of the super admin's Leads page: the status river, "Needs attention" and "Where leads come from". Every part
// is also a filter: it writes the same URL parameters the table's controls use. page.tsx fetches the numbers; a block
// whose call failed says so and leaves the table alone.

import { Bell, ChevronRight, Flame, Hand } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/cn';
import { LEAD_STATUS_LABELS, type LeadStatus } from '@/lib/types';
import {
  ATTENTION, JOURNEY, attentionPatch, humanizeSource, memberRate, pickedStatuses, riverPatch, topSources,
  type AttentionKey, type GlobalFilters, type SourceCount, type StatusCounts,
} from './data';
import { SourceIcon } from './parts';

export interface OverviewData {
  /** null: the stats call failed. */
  counts: StatusCounts | null;
  /** false: the stats call ignored some filter, so its counts are for all time. */
  countsMatch: boolean;
  /** Only the rows the API can filter by; null when all three calls failed. */
  attention: { key: AttentionKey; count: number }[] | null;
  /** null: the analytics call (which has the per-source counts) failed; `sourceNames` is the fallback. */
  sources: SourceCount[] | null;
  sourceNames: string[];
}

interface Props {
  data: OverviewData;
  filters: GlobalFilters;
  onFilter: (patch: Record<string, string | null>) => void;
  onMoreSources: () => void;
  onRetry: () => void;
}

const n = (v: number) => v.toLocaleString('en-US');
const TITLE = 'font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-site-ink/40';

function Retry({ what = 'Couldn’t load.', onRetry }: { what?: string; onRetry: () => void }) {
  return (
    <p className="text-[13px] text-site-ink/65">
      {what} <button type="button" onClick={onRetry} className={cn('rounded underline underline-offset-4 hover:text-site-ink', FOCUS)}>Retry</button>
    </p>
  );
}

// ───────── Status river ─────────

// Grey is opaque on purpose: a selected segment is this colour laid over an ink shape.
const TINT: Record<string, string> = { new: 'bg-site-sky', contacted: 'bg-[#EDEBE7]', trial_booked: 'bg-site-butter', member: 'bg-site-mint' };
const NOTCH = 14;
const SHAPE = {
  first: `polygon(0 0, calc(100% - ${NOTCH}px) 0, 100% 50%, calc(100% - ${NOTCH}px) 100%, 0 100%)`,
  middle: `polygon(0 0, calc(100% - ${NOTCH}px) 0, 100% 50%, calc(100% - ${NOTCH}px) 100%, 0 100%, ${NOTCH}px 50%)`,
  last: `polygon(0 0, 100% 0, 100% 100%, 0 100%, ${NOTCH}px 50%)`,
};
// Under 560px of card the chevrons become plain blocks, two to a row. (Written out in full so Tailwind sees them.)
const FLAT = '[@container(max-width:559px)]:![clip-path:none]';

function Segment({ stage, index, count, on, onClick }: { stage: LeadStatus; index: number; count: number | undefined; on: boolean; onClick: () => void }) {
  const shape = index === 0 ? SHAPE.first : index === JOURNEY.length - 1 ? SHAPE.last : SHAPE.middle;
  const round = cn(index === 0 && 'rounded-l-[10px]', index === JOURNEY.length - 1 && 'rounded-r-[10px]', '[@container(max-width:559px)]:rounded-[10px]');
  const label = LEAD_STATUS_LABELS[stage];
  return (
    <button
      type="button" onClick={onClick} aria-pressed={on} data-river={stage}
      aria-label={count === undefined ? label : `${label}, ${n(count)} ${count === 1 ? 'lead' : 'leads'}`}
      className="group relative h-[60px] min-w-[108px] text-left outline-none [@container(max-width:559px)]:!ml-0 [@container(max-width:559px)]:h-12 [@container(max-width:559px)]:!flex-[1_1_calc(50%-4px)]"
      // Widths follow the counts, never under 108px ("Trial booked" needs it beside the arrow). The 12px overlap leaves a 2px gap.
      style={{ flex: `${Math.max(count ?? 1, 1)} 1 0px`, marginLeft: index === 0 ? 0 : -(NOTCH - 2) }}
    >
      {/* The outline is a second shape: CSS outlines and rings are cut off by a clip-path. */}
      <span aria-hidden="true" className={cn('absolute inset-0', round, FLAT, on ? 'bg-site-ink2' : cn(TINT[stage], 'group-hover:brightness-[.97] group-focus-visible:bg-site-ink2/60'))} style={{ clipPath: shape }} />
      <span aria-hidden="true" className={cn('absolute inset-[2px]', TINT[stage], round, FLAT, !on && 'hidden group-focus-visible:block')} style={{ clipPath: shape }} />
      <span className={cn('relative flex h-full flex-col justify-center whitespace-nowrap pr-1.5 text-site-ink2', index === 0 ? 'pl-3' : 'pl-[19px]', '[@container(max-width:559px)]:!pl-3')}>
        <span className="text-[13px] font-medium leading-[18px]">{label}</span>
        {count !== undefined && <span className="text-[13px] tabular-nums leading-[18px]">{n(count)}</span>}
      </span>
    </button>
  );
}

function Chip({ label, count, on, name, onClick }: { label: string; count: number | undefined; on: boolean; name: string; onClick: () => void }) {
  return (
    <button
      type="button" onClick={onClick} aria-pressed={on} data-river={name}
      aria-label={count === undefined ? label : `${label}, ${n(count)} ${count === 1 ? 'lead' : 'leads'}`}
      className={cn('flex h-[60px] shrink-0 flex-col items-center justify-center rounded-[10px] px-1.5 text-[13px] leading-[18px] text-site-ink2 ring-inset transition-colors hover:bg-site-ink/[.03] [@container(max-width:559px)]:h-12 [@container(max-width:559px)]:flex-1', FOCUS, on ? 'ring-2 ring-site-ink2' : 'ring-1 ring-site-ink/15')}
    >
      <span className="font-medium">{label}</span>
      {count !== undefined && <span className="tabular-nums">{n(count)}</span>}
    </button>
  );
}

function River({ data, filters: f, onFilter, onRetry, className }: Pick<Props, 'data' | 'filters' | 'onFilter' | 'onRetry'> & { className: string }) {
  const picked = pickedStatuses(f);
  const c = data.counts;
  const count = (s: LeadStatus) => (c ? c[s] ?? 0 : undefined);
  const press = (s: LeadStatus | '') => () => onFilter(riverPatch(f, s));
  const rate = c ? memberRate(c.member ?? 0, c.all) : null;
  // "All time" only matters when something other than the status is filtering.
  const narrowed = !!(f.studioId || f.campaignId || f.source || f.duration || f.search || f.needs || f.hot || f.due || f.maxAttempts !== undefined);
  return (
    <Card noPadding className={className}>
      <div className="flex h-full flex-col p-5" data-overview="river">
        <h2 className={TITLE}>Where leads are</h2>
        <p className="text-[13px] leading-5 text-site-ink/60">Click a stage to filter</p>
        <div className="mt-3 [container-type:inline-size]">
          <div role="group" aria-label="Lead status" className="flex items-stretch gap-1.5 [@container(max-width:559px)]:flex-wrap">
            <Chip name="all" label="All" count={c?.all} on={picked.length === 0} onClick={press('')} />
            <div className="flex min-w-0 flex-1 [@container(max-width:559px)]:order-first [@container(max-width:559px)]:basis-full [@container(max-width:559px)]:flex-wrap [@container(max-width:559px)]:gap-2">
              {JOURNEY.map((s, i) => <Segment key={s} stage={s} index={i} count={count(s)} on={picked.includes(s)} onClick={press(s)} />)}
            </div>
            {(['paused', 'dropped'] as const).map((s) => <Chip key={s} name={s} label={LEAD_STATUS_LABELS[s]} count={count(s)} on={picked.includes(s)} onClick={press(s)} />)}
          </div>
        </div>
        <div className="mt-auto pt-4">
          <div className="border-t border-[var(--border-default)] pt-3">
            {!c ? <Retry what="Counts unavailable." onRetry={onRetry} /> : (
              <p className="min-h-[18px] text-[13px] leading-[18px] text-site-ink/65">
                {[narrowed && !data.countsMatch ? 'All time' : '', rate ? `${rate} of leads become members` : ''].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

// ───────── Needs attention ─────────

const ICON = { hot: Flame, person: Hand, due: Bell } as const;

function Attention({ data, filters: f, onFilter, onRetry, className }: Pick<Props, 'data' | 'filters' | 'onFilter' | 'onRetry'> & { className: string }) {
  const on = { hot: f.hot, person: f.needs, due: f.due };
  return (
    <Card noPadding className={className}>
      <div className="p-5" data-overview="attention">
        <h2 className={TITLE}>Needs attention</h2>
        {data.attention === null ? <div className="mt-3"><Retry onRetry={onRetry} /></div> : (
          <ul className="mt-2 divide-y divide-[var(--border-default)]">
            {data.attention.map((row) => {
              const meta = ATTENTION.find((a) => a.key === row.key)!;
              const Icon = ICON[row.key];
              const urgent = row.key === 'due' && row.count > 0;
              const pressed = on[row.key];
              return (
                <li key={row.key} className="py-1">
                  <button
                    type="button" aria-pressed={pressed} data-attention={row.key}
                    onClick={() => onFilter(attentionPatch(meta.param, pressed))}
                    className={cn('-mx-2 flex h-10 w-[calc(100%+16px)] items-center gap-3 rounded-[10px] px-2 text-left transition-colors hover:bg-site-ink/[.03]', FOCUS, pressed && 'bg-site-ink/[.05] ring-1 ring-inset ring-site-ink2')}
                  >
                    <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-full', urgent ? 'bg-site-blush text-rose-600' : 'bg-site-ink/[.05] text-site-ink/75')}>
                      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[14px] text-site-ink2">{meta.label}</span>
                    <span className={cn('text-[15px] font-semibold tabular-nums', urgent ? 'text-rose-600' : 'text-site-ink2')}>{n(row.count)}</span>
                    <ChevronRight className={cn('h-4 w-4 shrink-0', urgent ? 'text-rose-600' : 'text-site-ink/55')} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

// ───────── Where leads come from ─────────

function Sources({ data, filters: f, onFilter, onMoreSources, onRetry, className }: Props & { className: string }) {
  const counted = data.sources ? topSources(data.sources) : null;
  const names = data.sourceNames.filter((s) => s.trim());
  const list: { source: string; count?: number }[] = counted ? counted.top : names.slice(0, 5).map((source) => ({ source }));
  const more = counted ? counted.more : Math.max(0, names.length - 5);
  // The analytics call takes a business and a period only, so say so when something else is narrowing the table.
  const otherFilters = !!(f.campaignId || f.status || f.statuses.length || f.search || f.needs || f.hot || f.due || f.maxAttempts !== undefined);
  return (
    <Card noPadding className={className}>
      <div className="p-5" data-overview="sources">
        <h2 className={TITLE}>Where leads come from</h2>
        {list.length === 0 ? (
          <div className="mt-3">{counted ? <p className="text-[13px] text-site-ink/60">No sources for these leads yet.</p> : <Retry onRetry={onRetry} />}</div>
        ) : (
          <>
            <ul className="mt-2">
              {list.map((r) => {
                const pressed = f.source === r.source;
                const name = humanizeSource(r.source) || r.source;
                return (
                  <li key={r.source}>
                    <button
                      type="button" aria-pressed={pressed} data-source={r.source}
                      aria-label={r.count === undefined ? name : `${name}, ${n(r.count)} ${r.count === 1 ? 'lead' : 'leads'}`}
                      onClick={() => onFilter({ source: pressed ? null : r.source })}
                      className={cn('-mx-2 flex h-7 w-[calc(100%+16px)] items-center gap-2.5 rounded-lg px-2 text-left transition-colors hover:bg-site-ink/[.03]', FOCUS, pressed && 'bg-site-ink/[.05] ring-1 ring-inset ring-site-ink2')}
                    >
                      <SourceIcon raw={r.source} />
                      <span className={cn('truncate text-[13px] text-site-ink2', r.count === undefined ? 'flex-1' : 'w-[76px] shrink-0')}>{name}</span>
                      {r.count !== undefined && (
                        <>
                          <span aria-hidden="true" className="h-1.5 min-w-[40px] flex-1 overflow-hidden rounded-full bg-site-ink/[.07]">
                            <span className="block h-full rounded-full bg-site-fill-sky" style={{ width: `${Math.max(2, (r.count / counted!.max) * 100)}%` }} />
                          </span>
                          <span className="w-8 shrink-0 text-right text-[13px] tabular-nums text-site-ink2">{n(r.count)}</span>
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            {more > 0 && <button type="button" onClick={onMoreSources} className={cn('mt-1 rounded text-[13px] text-site-ink/65 hover:text-site-ink hover:underline', FOCUS)}>+{more} more</button>}
            {!counted && <div className="mt-2"><Retry what="Couldn’t load the counts." onRetry={onRetry} /></div>}
            {counted && otherFilters && <p className="mt-1.5 text-[12px] leading-4 text-site-ink/55">Counts follow the business and period only.</p>}
          </>
        )}
      </div>
    </Card>
  );
}

export function LeadsOverview(props: Props) {
  const rows = props.data.attention;
  const showAttention = rows === null || rows.length > 0;
  return (
    // Three across from 1480px (the river needs about 580px). 1024–1479px: the river on its own row. Below: stacked.
    <div className={cn('grid gap-4 lg:grid-cols-2', showAttention ? 'min-[1480px]:grid-cols-[minmax(0,2.5fr)_minmax(0,1fr)_minmax(0,1.2fr)]' : 'min-[1480px]:grid-cols-[minmax(0,2.5fr)_minmax(0,1.2fr)]')}>
      <River {...props} className="lg:col-span-2 min-[1480px]:col-span-1" />
      {showAttention && <Attention {...props} className="h-full" />}
      <Sources {...props} className={cn('h-full', !showAttention && 'lg:col-span-2 min-[1480px]:col-span-1')} />
    </div>
  );
}
