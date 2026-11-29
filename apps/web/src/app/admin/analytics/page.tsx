import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  AlarmClock, ArrowRight, Footprints, Globe, Link2, MessageCircle, Phone, Plus, Search, Users,
} from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { brandInitials } from '@/lib/color';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/Badge';
import { buttonClass } from '@/components/ui/Button';
import { relativeTime } from '@/lib/datetime';
import type { LeadStatus } from '@/lib/types';
import { HeaderActions } from '@/components/HeaderActions';
import { ChannelIcon, type ChannelName } from '@/components/site/ChannelIcon';
import { SiteIcon } from '@/components/site/SiteIcon';
import { CountUp } from '@/components/site/CountUp';
import { Reveal } from '@/components/site/Reveal';
import { ChartTips } from '../studios/ChartTips';
import { BlockError } from './BlockError';
import { DailyChart } from './DailyChart';
import { LeadJourneyCard } from './LeadJourneyCard';
import { DateRangePicker } from '@/components/DateRangePicker';
import { ScopePicker } from './Pickers';
import {
  analyticsHref, getCampaigns, getDaily, getRecentLeads, getReminders, getStats, getStudios, getSummary, leadsHref, parseRange,
  type Range, type SearchParams,
} from './data';

// Super admin Analytics — "The lead journey".
// One date range (URL) drives every block; each block loads on the server behind its own skeleton and fails on its own.

const STAGE_LABEL: Record<LeadStatus, string> = { new: 'New', contacted: 'Contacted', trial_booked: 'Booked', member: 'Customer', paused: 'Paused', dropped: 'Dropped' };
/** API rates are fractions (0–1); tolerate a percentage just in case. */
const pct = (v?: number) => Math.round(!v || !Number.isFinite(v) ? 0 : v <= 1 ? v * 100 : v);
const num = (v?: number) => (Number.isFinite(v) ? (v as number) : 0);

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireSession();
  // Backend-enforced too (identity.RequireRole(RoleSuperAdmin) on this route group) — this redirect is just so a
  // non-super-admin never sees a generic error-boundary crash for what's really "you can't be here."
  if (me.role !== 'super_admin') {
    redirect(me.studioId ? `/admin/studios/${me.studioId}` : '/admin/studios');
  }
  const sp = await searchParams;
  const range = parseRange(sp);
  const studios = await getStudios().catch(() => []);
  const studio = sp.studioId ? studios.find((s) => s.id === sp.studioId) : undefined;
  const studioId = studio?.id;
  const scopeName = studio?.name ?? 'All businesses';
  const k = `${studioId ?? 'all'}-${range.from}-${range.to}`; // re-suspend blocks when the scope or range changes

  return (
    <ChartTips className="space-y-4 pb-2">
      <Reveal />
      <HeaderActions>
        <ScopePicker businesses={studios.map((s) => ({ id: s.id, name: s.name }))} studioId={studioId} range={range} />
        <DateRangePicker range={range} basePath="/admin/analytics" keep={{ studioId }} />
        {studioId && (
          <Link href={`/admin/studios/${studioId}/campaigns/new`} className={buttonClass('primary', 'md', 'px-2.5 sm:px-4')} aria-label="New campaign">
            <Plus className="h-[18px] w-[18px]" /><span className="hidden lg:inline">New campaign</span>
          </Link>
        )}
      </HeaderActions>

      <Suspense key={`hero-${k}`} fallback={<Skeleton className="h-[318px]" />}>
        <Hero range={range} studioId={studioId} scopeName={scopeName} isBusiness={!!studio} />
      </Suspense>

      <div data-stagger className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <div className="lg:col-span-2">
          <Suspense key={`daily-${k}`} fallback={<Skeleton className="h-[318px]" />}><Daily range={range} studioId={studioId} /></Suspense>
        </div>
        <Suspense key={`follow-${k}`} fallback={<Skeleton className="h-[318px]" />}><FollowUp range={range} studioId={studioId} /></Suspense>
        <Suspense key={`src-${k}`} fallback={<Skeleton className="h-[262px]" />}><Sources range={range} studioId={studioId} /></Suspense>
        <Suspense key={`camp-${k}`} fallback={<Skeleton className="h-[262px]" />}><Campaigns range={range} studioId={studioId} /></Suspense>
        <Suspense key={`biz-${k}`} fallback={<Skeleton className="h-[262px]" />}>
          {studioId ? <RecentLeads studioId={studioId} /> : <Businesses range={range} />}
        </Suspense>
      </div>
    </ChartTips>
  );
}

/* ─────────────── Hero: headline, time lapses, the lead journey ─────────────── */

async function Hero({ range, studioId, scopeName, isBusiness }: { range: Range; studioId?: string; scopeName: string; isBusiness: boolean }) {
  let summary, stats;
  try {
    [summary, stats] = await Promise.all([getSummary(studioId, range.from, range.to), getStats(studioId)]);
  } catch {
    return <BlockError what="the lead journey" />;
  }
  const total = num(summary.totalLeads), customers = num(summary.memberLeads);
  // Contacted isn't in the period summary: this is the CURRENT number of leads in "contacted" (LeadStats.byStatus),
  // not "contacted during the range". Every other stage is a period count. (API gap; see the spec.)
  const contactedNow = num(stats.byStatus?.contacted);
  const lead = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'lead' : 'leads'}`;
  const headline = total === 0
    ? (isBusiness ? `${scopeName} had no leads in this period.` : 'No leads came in this period.')
    : `${isBusiness ? `${scopeName} had ${lead(total)}.` : `${lead(total)} came in.`} ${customers.toLocaleString('en')} became`;
  const stage = (s: LeadStatus, count: number) => ({ label: STAGE_LABEL[s], count, href: leadsHref(studioId, `statuses=${s}`) });

  return (
    <LeadJourneyCard
      pill={`${range.label} · ${scopeName}`}
      period={range.label}
      headline={headline}
      accent={total === 0 ? undefined : customers === 1 ? 'a customer.' : 'customers.'}
      times={[['First reply', summary.avgResponseTimeLapseSecs], ['Lead → booked', summary.leadToTrialTimeLapseSecs], ['Booked → customer', summary.trialToMemberTimeLapseSecs]]}
      stages={[stage('new', num(summary.newLeads)), stage('contacted', contactedNow), stage('trial_booked', num(summary.trialBookedLeads)), stage('member', customers)]}
      rates={[`${pct(summary.connectionRate)}% connected`, `${pct(summary.conversionRate)}% booked`, `${pct(summary.trialToMemberRate)}% become customers`]}
      paused={stage('paused', num(summary.pausedLeads))}
      dropped={stage('dropped', num(summary.droppedLeads))}
      footer={`All time: ${num(stats.total).toLocaleString('en')} leads`}
    />
  );
}

/* ─────────────── Daily chart ─────────────── */

async function Daily({ range, studioId }: { range: Range; studioId?: string }) {
  let points;
  try { points = await getDaily(studioId, range.from, range.to); } catch { return <BlockError what="the daily chart" />; }
  const data = points.filter((p) => !Number.isNaN(Date.parse(p.date))).map((p) => ({ date: p.date.slice(0, 10), leads: num(p.connectedLeads), conversions: num(p.convertedLeads), messages: num(p.outboundMessagesSent) }));
  const empty = data.every((p) => !p.leads && !p.conversions && !p.messages);
  return (
    <Block title="Daily leads and conversions"
      right={<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-site-ink/70">
        <Key swatch="bg-site-lavender ring-1 ring-black/10" line="bg-site-ink2">Leads</Key>
        <Key swatch="bg-[#2F9E57]">Conversions</Key>
        <Key swatch="bg-site-ink/[0.12]">Messages sent</Key>
      </div>}>
      {empty
        ? <Empty>No activity in this period.</Empty>
        : <div className="mt-3"><DailyChart points={data} /></div>}
    </Block>
  );
}

/* ─────────────── Needs follow-up ─────────────── */

async function FollowUp({ range, studioId }: { range: Range; studioId?: string }) {
  let summary, reminders;
  try { [summary, reminders] = await Promise.all([getSummary(studioId, range.from, range.to), getReminders(studioId)]); } catch { return <BlockError what="follow-ups" />; }
  const rows: [React.ElementType, number, string, string, string][] = [
    [Phone, num(summary.followupsRequired), 'Follow-ups due', 'Open', leadsHref(studioId, 'statuses=new,contacted&maxAttempts=3')],
    // The global leads list has no "reminder due" filter yet, so the global link opens all leads.
    [AlarmClock, reminders, 'Reminders due', 'Open', studioId ? `/admin/studios/${studioId}/leads?reminderDue=true` : '/admin/leads'],
    // The summary doesn't say which business the unanswered conversations belong to; globally we open Businesses.
    [MessageCircle, num(summary.unrespondedMessages), 'Unanswered conversations', 'View', studioId ? `/admin/studios/${studioId}/inbox` : '/admin/studios'],
  ];
  const total = rows.reduce((s, r) => s + r[1], 0);
  return (
    <Block title={<>Needs follow-up{total > 0 && <Badge className="ml-2 align-[3px] font-sans">{total}</Badge>}</>}>
      <ul className="mt-2">
        {rows.map(([Icon, n, label, action, to]) => (
          <li key={label} className="flex min-h-[58px] items-center gap-3 border-b border-[var(--border-default)] py-2 last:border-b-0">
            <SiteIcon icon={Icon} className="h-[26px] w-[26px] dark:text-zinc-100" />
            <span className={cn('h-2 w-2 shrink-0 rounded-full', n ? 'bg-site-yellow ring-1 ring-black/10' : 'bg-site-ink/15')} aria-hidden="true" />
            <span className="w-9 shrink-0 text-[22px] font-semibold tabular-nums leading-none text-site-ink2"><CountUp value={String(n)} /></span>
            <span className="min-w-0 flex-1 text-[15px] leading-5 text-site-ink2">{label}</span>
            <Link href={to} className={buttonClass('secondary', 'sm', 'shrink-0')}>{action}</Link>
          </li>
        ))}
      </ul>
    </Block>
  );
}

/* ─────────────── Leaderboards ─────────────── */

type PlatformInfo = { label: string; logo?: ChannelName; icon?: React.ElementType };
const PLATFORM: Record<string, PlatformInfo> = {
  instagram: { label: 'Instagram', logo: 'Instagram' }, whatsapp: { label: 'WhatsApp', logo: 'WhatsApp' },
  facebook: { label: 'Facebook', logo: 'Facebook' }, tiktok: { label: 'TikTok', logo: 'TikTok' },
  website: { label: 'Website', icon: Globe }, referral: { label: 'Referral', icon: Users },
  'walk-in': { label: 'Walk-in', icon: Footprints }, 'google-ads': { label: 'Google Ads', icon: Search },
};
const platform = (key: string): PlatformInfo => PLATFORM[key.toLowerCase()] ?? { label: key ? key.charAt(0).toUpperCase() + key.slice(1).replace(/[-_]/g, ' ') : 'Unknown', icon: Link2 };

async function Sources({ range, studioId }: { range: Range; studioId?: string }) {
  let summary;
  try { summary = await getSummary(studioId, range.from, range.to); } catch { return <BlockError what="lead sources" />; }
  const rows = (Array.isArray(summary.byPlatform) ? summary.byPlatform : []).filter((p) => p.totalLeads > 0).sort((a, b) => b.totalLeads - a.totalLeads);
  const total = rows.reduce((s, r) => s + r.totalLeads, 0);
  return (
    <Block title="Where leads come from">
      {rows.length === 0 ? <Empty>No leads in this period.</Empty> : (
        <Board bar="bg-site-lavender" rows={rows.slice(0, 4).map((r) => {
          const p = platform(r.platform);
          return {
            key: r.platform, label: p.label, value: r.totalLeads, share: r.totalLeads / rows[0]!.totalLeads,
            note: `${Math.round((r.totalLeads / total) * 100)}%`,
            tip: `${p.label}\n${r.totalLeads} leads (${Math.round((r.totalLeads / total) * 100)}% of all) · ${r.convertedLeads} became customers`,
            icon: p.logo ? <ChannelIcon channel={p.logo} size={20} /> : p.icon ? <SiteIcon icon={p.icon} className="h-[26px] w-[26px] dark:text-zinc-100" /> : null,
          };
        })} />
      )}
    </Block>
  );
}

async function Campaigns({ range, studioId }: { range: Range; studioId?: string }) {
  let summary, campaigns;
  try { [summary, campaigns] = await Promise.all([getSummary(studioId, range.from, range.to), getCampaigns(studioId)]); } catch { return <BlockError what="campaigns" />; }
  const owner = new Map(campaigns.map((c) => [c.id, c.studioId]));
  const rows = (Array.isArray(summary.byCampaign) ? summary.byCampaign : []).filter((c) => c.totalLeads > 0).sort((a, b) => b.totalLeads - a.totalLeads);
  return (
    <Block title="Top campaigns" right={<ViewAll href={studioId ? `/admin/studios/${studioId}/campaigns` : '/admin/campaigns'} />}>
      {rows.length === 0 ? <Empty>No campaign leads in this period.</Empty> : (
        <Board bar="bg-site-green" stacked rows={rows.slice(0, 3).map((c) => {
          const sid = owner.get(c.id);
          return {
            key: c.id, label: c.name, value: c.totalLeads, share: c.totalLeads / rows[0]!.totalLeads, note: `${pct(c.conversionRate)}%`,
            tip: `${c.name}\n${c.totalLeads} leads · ${pct(c.conversionRate)}% became customers`,
            href: sid ? `/admin/studios/${sid}/campaigns/${c.id}` : undefined,
          };
        })} />
      )}
    </Block>
  );
}

async function Businesses({ range }: { range: Range }) {
  let studios;
  try { studios = await getStudios(); } catch { return <BlockError what="businesses" />; }
  const rows = studios.filter((s) => (s.leadCount ?? 0) > 0).sort((a, b) => (b.leadCount ?? 0) - (a.leadCount ?? 0));
  return (
    <Block title="Leads by business" sub="All time" right={<ViewAll href="/admin/studios" />}>
      {rows.length === 0 ? <Empty>No leads yet.</Empty> : (
        <Board bar="bg-site-ink2/70" rows={rows.slice(0, 3).map((s) => ({
          key: s.id, label: s.name, value: s.leadCount ?? 0, share: (s.leadCount ?? 0) / (rows[0]!.leadCount || 1),
          tip: `${s.name}\n${(s.leadCount ?? 0).toLocaleString('en')} leads, all time · show this business`,
          href: analyticsHref(range, s.id),
          icon: <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-site-butter/70 text-[14px] font-medium text-site-ink2">{brandInitials(s.name)}</span>,
        }))} />
      )}
    </Block>
  );
}

async function RecentLeads({ studioId }: { studioId: string }) {
  let leads;
  try { leads = await getRecentLeads(studioId); } catch { return <BlockError what="recent leads" />; }
  return (
    <Block title="Recent leads" right={<ViewAll href={`/admin/studios/${studioId}/leads`} />}>
      {leads.length === 0 ? <Empty>No leads yet.</Empty> : (
        <ul className="mt-2">
          {leads.map((l) => (
            <li key={l.id}>
              <Link href={`/admin/studios/${studioId}/leads/${l.id}`} className="-mx-2 flex min-h-[44px] items-center gap-3 rounded-[10px] px-2 transition-colors hover:bg-site-paper">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-site-butter/70 text-[13px] font-medium text-site-ink2">{brandInitials(l.name || '?')}</span>
                <span className="min-w-0 flex-1 truncate text-[15px] text-site-ink2">{l.name || 'Unknown'}</span>
                <Badge className="shrink-0">{STAGE_LABEL[l.status] ?? l.status}</Badge>
                <span className="w-14 shrink-0 text-right text-[13px] text-site-ink/50">{relativeTime(l.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

/* ─────────────── Building blocks ─────────────── */

function Block({ title, sub, right, children }: { title: React.ReactNode; sub?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="site-shadow-block h-full rounded-[22px] bg-white px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">{title}</h3>
          {sub && <p className="text-[13px] text-site-ink/55">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

type BoardRow = { key: string; label: string; value: number; share: number; note?: string; tip: string; href?: string; icon?: React.ReactNode };

/** A short leaderboard: one bar colour per card (no per-item rainbow). */
function Board({ rows, bar, stacked }: { rows: BoardRow[]; bar: string; stacked?: boolean }) {
  return (
    <ul className="mt-3 space-y-1">
      {rows.map((r) => {
        const body = (
          <>
            {r.icon && <span className="grid w-9 shrink-0 place-items-center">{r.icon}</span>}
            <span className={cn('min-w-0 flex-1', !stacked && 'flex items-center gap-3')}>
              <span className={cn('block truncate text-[15px] text-site-ink2', !stacked && 'w-[38%] shrink-0')}>{r.label}</span>
              <span className={cn('block h-2 overflow-hidden rounded-full bg-site-ink/[0.06]', stacked ? 'mt-1.5' : 'flex-1')}>
                <span className={cn('block h-full rounded-full', bar)} style={{ width: `${Math.max(4, Math.round(r.share * 100))}%` }} />
              </span>
            </span>
            <span className="shrink-0 text-right text-[15px] tabular-nums text-site-ink2"><span className="font-semibold">{r.value.toLocaleString('en')}</span>{r.note && <span className="text-site-ink/50"> · {r.note}</span>}</span>
          </>
        );
        const cls = '-mx-2 flex min-h-[46px] items-center gap-3 rounded-[10px] px-2 py-1.5';
        return (
          <li key={r.key} data-tip={r.tip}>
            {r.href ? <Link href={r.href} className={cn(cls, 'transition-colors hover:bg-site-paper')}>{body}</Link> : <div className={cls}>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function Key({ swatch, line, children }: { swatch: string; line?: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn('relative h-2.5 w-2.5 rounded-full', swatch)} aria-hidden="true">{line && <span className={cn('absolute inset-x-[-3px] top-1/2 h-[1.5px] -translate-y-1/2 rounded-full', line)} />}</span>
      {children}
    </span>
  );
}

function ViewAll({ href }: { href: string }) {
  return <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-[14px] text-site-ink/65 hover:text-site-ink2">View all <ArrowRight className="h-4 w-4" /></Link>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="grid min-h-[140px] place-items-center text-[15px] text-site-ink/55">{children}</p>;
}

function Skeleton({ className }: { className: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-[22px] bg-white/70 ring-1 ring-black/[0.04]', className)} />;
}
