'use client';

// The top of the super admin's Campaigns page: four summary tiles and the "Leads by business" bar. Everything is worked
// out from the campaigns the page already holds, and every clickable part sets the same URL filter the table uses.

import * as Popover from '@radix-ui/react-popover';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { StatCard } from '@/components/ui/StatCard';
import { Tabs } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import { barParts, type Business, type OverviewFilters, type View, type overviewTotals } from './data';
import { setParams } from './parts';

const n = (v: number) => v.toLocaleString('en-US');
export const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;

// ───────── Summary tiles ─────────

/** 44px so the percentage can be set at 12px, the app's smallest text size. */
function Ring({ pct }: { pct: number }) {
  const r = 19, len = 2 * Math.PI * r;
  return (
    <span className="relative grid h-11 w-11 shrink-0 place-items-center self-center">
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden="true" fill="none" strokeWidth="4">
        <circle cx="22" cy="22" r={r} className="stroke-site-ink/[.08]" />
        {pct > 0 && <circle cx="22" cy="22" r={r} className="stroke-site-fill-mint" strokeLinecap="round" strokeDasharray={`${(Math.min(pct, 100) / 100) * len} ${len}`} />}
      </svg>
      <span className="text-[12px] font-medium tabular-nums text-site-ink2">{pct}%</span>
    </span>
  );
}

const chevron = <ChevronRight className="h-4 w-4 shrink-0 self-center text-site-ink2/60" aria-hidden="true" />;
const TILE = '!rounded-2xl !px-5 !py-4';

export function SummaryTiles({ totals: t, filters: f }: { totals: ReturnType<typeof overviewTotals>; filters: OverviewFilters }) {
  const activeOn = f.status === 'active', quietOn = f.health === 'no-leads', newOn = f.created === 'month';
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-overview="tiles">
      <StatCard
        plainValue className={TILE} title="Active" value={n(t.active)} of={n(t.total)} hint="Running now" side={<Ring pct={t.activePct} />}
        pressed={activeOn} actionLabel={`Active: ${t.active} of ${t.total}. ${activeOn ? 'Show all campaigns' : 'Show the active ones'}`}
        onClick={() => setParams({ status: activeOn ? null : 'active' })}
      />
      <StatCard plainValue className={TILE} title="Leads from campaigns" value={n(t.leads)} hint={`Across ${plural(t.businessesWithLeads, 'business', 'businesses')}`} />
      <StatCard
        plainValue className={TILE} value={n(t.noLeads)} hint="Active, nothing yet" side={chevron}
        title={<span className="inline-flex items-center gap-2">No leads yet<span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-site-fill-butter" /></span>}
        pressed={quietOn} actionLabel={`No leads yet: ${t.noLeads}. ${quietOn ? 'Remove this filter' : 'Show them'}`}
        // These are active campaigns, so the status tab goes back to All (Inactive would show nothing).
        onClick={() => setParams(quietOn ? { health: null } : { health: 'no-leads', status: null })}
      />
      <StatCard
        plainValue className={TILE} title="New this month" value={n(t.newThisMonth)} hint={`Created in ${t.month}`} side={chevron}
        pressed={newOn} actionLabel={`New this month: ${t.newThisMonth}. ${newOn ? 'Remove this filter' : 'Show them'}`}
        onClick={() => setParams({ created: newOn ? null : 'month' })}
      />
    </div>
  );
}

// ───────── Leads by business ─────────

/** By rank, not by business: the biggest is always mint, the next sky, and so on. */
const RANK = ['bg-site-fill-mint', 'bg-site-fill-sky', 'bg-site-fill-butter', 'bg-site-fill-rose', 'bg-site-fill-sand'];
const HATCH = { backgroundImage: 'repeating-linear-gradient(135deg, transparent 0 5px, rgba(18,19,24,.1) 5px 6px)' };
// A column is as wide as its share of the leads (never under 64px). Under 112px it shows the count without the name,
// except "others", which is never under 96px and keeps its label.
const COLUMN = 'group flex min-w-[64px] flex-col gap-2 text-left outline-none [container-type:inline-size]';
const BAR = 'flex h-9 items-center justify-center gap-2 overflow-hidden rounded-[10px] px-2 text-[13px] text-site-ink2 ring-inset ring-site-ink2 group-hover:brightness-[.97] group-focus-visible:ring-2';
const NARROW = '[@container(max-width:111px)]:hidden';

/** `always`: keep the name even in a narrow column ("4 others" has no initials to stand for it). */
function Legend({ tile, name, count, always }: { tile: React.ReactNode; name: string; count: number; always?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2 px-1.5">
      {tile}
      <span className="min-w-0 leading-4">
        <span className={cn('block truncate text-[12px] text-site-ink2', !always && NARROW)}>{name}</span>
        <span className="block text-[13px] font-semibold tabular-nums text-site-ink2">{n(count)}</span>
      </span>
    </span>
  );
}

function Tile({ business, logo }: { business: Business; logo?: string }) {
  return logo
    // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, from its settings
    ? <img src={logo} alt="" className="h-6 w-6 shrink-0 rounded-[7px] object-cover" />
    : <InitialsTile name={business.name} className="h-6 w-6 rounded-[7px] text-[12px]" />;
}

export function BusinessBar({ ranked, selected, logos, view, onView }: { ranked: Business[]; selected: string; logos: Record<string, string>; view: View; onView: (v: View) => void }) {
  const { top, others, otherLeads } = barParts(ranked);
  const [open, setOpen] = useState(false);
  const pick = (id: string) => setParams({ business: selected === id ? null : id });
  const inOthers = others.some((b) => b.id === selected);
  return (
    <Card noPadding>
      <div className="p-5" data-overview="bar">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">Leads by business</h2>
            <p className="text-[13px] leading-5 text-site-ink/60">Click a business to filter</p>
          </div>
          <ViewSwitch view={view} onView={onView} />
        </div>
        {/* Scrolls sideways when the columns can't all keep their minimum width. */}
        <div className="-m-1 mt-3 overflow-x-auto p-1">
          <div role="group" aria-label="Leads by business" className="flex gap-0.5">
            {top.map((b, i) => (
              <button key={b.id} type="button" onClick={() => pick(b.id)} aria-pressed={selected === b.id} aria-label={`${b.name}, ${plural(b.leads, 'lead')}`} title={b.name} className={COLUMN} style={{ flex: `${b.leads} 1 0px` }}>
                <span className={cn(BAR, RANK[i], selected === b.id && 'ring-2')} data-segment>
                  <span className={cn('line-clamp-2 min-w-0 font-medium leading-[15px]', NARROW)}>{b.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{n(b.leads)}</span>
                </span>
                <Legend tile={<Tile business={b} logo={logos[b.id]} />} name={b.name} count={b.leads} />
              </button>
            ))}
            {others.length > 0 && (
              <Popover.Root open={open} onOpenChange={setOpen}>
                <Popover.Trigger asChild>
                  <button type="button" aria-label={`${plural(others.length, 'other business', 'other businesses')}, ${plural(otherLeads, 'lead')}`} className={cn(COLUMN, '!min-w-[96px]')} style={{ flex: `${otherLeads} 1 0px` }}>
                    <span className={cn(BAR, 'bg-site-ink/[.05]', inOthers && 'ring-2')} style={HATCH} data-segment>
                      <span className="min-w-0 truncate font-medium">{n(others.length)} others</span>
                      <span className="shrink-0 font-semibold tabular-nums">{n(otherLeads)}</span>
                    </span>
                    <Legend tile={<span aria-hidden="true" className="h-6 w-6 shrink-0 rounded-[7px] bg-site-ink/[.05]" style={HATCH} />} name={`${n(others.length)} others`} count={otherLeads} always />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content align="end" sideOffset={6} className="site-shadow-block z-50 max-h-[320px] w-[280px] overflow-y-auto rounded-2xl border border-site-ink/[0.07] bg-white p-1.5">
                    <ul aria-label="Other businesses">
                      {others.map((b) => (
                        <li key={b.id}>
                          <button type="button" aria-pressed={selected === b.id} onClick={() => { setOpen(false); pick(b.id); }} className={cn('flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[14px] text-site-ink2 outline-none hover:bg-site-paper focus-visible:ring-2 focus-visible:ring-site-ink/30', selected === b.id && 'bg-site-paper ring-1 ring-inset ring-site-ink2')}>
                            <Tile business={b} logo={logos[b.id]} />
                            <span className="min-w-0 flex-1 truncate" title={b.name}>{b.name}</span>
                            <span className="font-semibold tabular-nums">{n(b.leads)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function ViewSwitch({ view, onView }: { view: View; onView: (v: View) => void }) {
  return <Tabs<View> label="View" value={view} onChange={onView} items={[{ key: 'list', label: 'List' }, { key: 'business', label: 'By business' }]} />;
}
