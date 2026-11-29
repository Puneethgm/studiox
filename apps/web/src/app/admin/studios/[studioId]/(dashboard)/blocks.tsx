// The blocks of the business dashboard. Each is a server component that loads its own data behind its own skeleton,
// and shows its own "couldn't load" or "no access" state, so one failing source never blanks the page.

import Link from 'next/link';
import { ArrowRight, Bell, DoorOpen, Globe, Link2, MessageCircle, Phone, Users } from 'lucide-react';
import { BlockError } from '@/app/admin/analytics/BlockError';
import { DailyChart } from '@/app/admin/analytics/DailyChart';
import { LeadJourneyCard } from '@/app/admin/analytics/LeadJourneyCard';
import { StatusPill } from '@/app/admin/leads/parts';
import { BrandLogo } from '@/components/site/BrandLogo';
import { CountUp } from '@/components/site/CountUp';
import { buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { agoWords, formatLongDay } from '@/lib/datetime';
import type { Range } from '@/lib/dateRange';
import { LEAD_STATUS_LABELS, type LeadStatus } from '@/lib/types';
import type { Sources } from './data';
import { Greeting } from './Greeting';
import {
  HERO_COUNTS_FOLLOW_RANGE, allClear, campaignRows, dailyPoints, fmt, headline, leadsHref, leadsPeriod, num, pct, periodWords,
  recentName, sourceInfo, sourceRows, type Loaded,
} from './logic';

export interface BlockProps {
  studioId: string;
  range: Range;
  data: Sources;
  /** Which of the business's sections this user may open (staff permissions). */
  can: (section: 'inbox' | 'leads' | 'campaigns' | 'pipeline') => boolean;
}

const LINK = 'text-site-ink2 underline decoration-site-ink/30 underline-offset-4 hover:decoration-site-ink';
const noAccess = (section: 'Leads' | 'Inbox' | 'Campaigns') => `You don’t have access to ${section}`;

/* ─────────────── Hero: what needs you now ─────────────── */

export async function Hero({ studioId, range, data, can, now, name }: BlockProps & { now: Date; name: string }) {
  const [unanswered, followups, reminders] = await Promise.all([data.unanswered(), data.followups(), data.reminders()]);
  const caption = HERO_COUNTS_FOLLOW_RANGE ? periodWords(range) : '';
  const followQuery = { needsManualFollowup: 'true', ...(HERO_COUNTS_FOLLOW_RANGE ? leadsPeriod(range) : {}) };
  const clear = allClear([unanswered, followups, reminders]);
  const tiles = [
    { label: 'Unanswered chats', Icon: MessageCircle, keycap: 'bg-site-sky', count: unanswered, section: 'Inbox' as const, href: can('inbox') ? `/admin/studios/${studioId}/inbox?unresponded=true` : null, action: 'Open inbox', caption },
    { label: 'Follow-ups due', Icon: Phone, keycap: 'bg-site-butter', count: followups, section: 'Leads' as const, href: can('leads') ? leadsHref(studioId, followQuery) : null, action: 'Open leads', caption },
    // Reminders never follow the date range (the list call takes no dates), and its caption says so.
    { label: 'Reminders due', Icon: Bell, keycap: 'bg-site-blush', count: reminders, section: 'Leads' as const, href: can('leads') ? leadsHref(studioId, { reminderDue: 'true' }) : null, action: 'Open leads', caption: 'as of now' },
  ];

  return (
    <Card noPadding className="relative isolate overflow-hidden rounded-[20px]">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[url('/assets/paper-texture.webp')] bg-[length:298px_211px] opacity-[0.07] mix-blend-multiply" />
      <div className="p-5">
        <p className="text-[15px] leading-5 text-site-ink/65">{formatLongDay(now)}</p>
        <Greeting name={name} rest={clear ? 'Nothing needs you right now.' : 'Here’s what needs you today.'} />
        <ul className="mt-4 grid grid-cols-1 gap-3.5 lg:grid-cols-3">
          {tiles.map((t) => {
            const body = (
              <>
                <span aria-hidden="true" className={cn('grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[12px] text-site-ink2 lg:max-xl:h-9 lg:max-xl:w-9 lg:max-xl:rounded-[10px]', t.keycap)}>
                  <t.Icon className="h-[26px] w-[26px] lg:max-xl:h-5 lg:max-xl:w-5" strokeWidth={1.7} />
                </span>
                <span className="min-w-0 flex-1">
                  {t.count.state === 'ok' && <span className="block text-[26px] min-[1440px]:text-[30px] font-semibold leading-8 tracking-[-0.02em] text-site-ink2"><CountUp value={fmt(t.count.data)} /></span>}
                  <span className="block text-[16px] leading-[22px] text-site-ink2">{t.label}</span>
                  {t.count.state === 'denied' && <span className="block text-[13px] leading-5 text-site-ink/55">{noAccess(t.section)}</span>}
                  {t.count.state === 'ok' && (
                    <span className="block text-[14px] leading-5 text-site-ink/60">
                      {clear ? 'All clear' : (
                        <>
                          {/* One line where the tile is wide enough, two where it isn't. */}
                          {t.caption && (
                            <>
                              <span className="max-sm:block lg:max-[1439px]:block">{t.caption.charAt(0).toUpperCase() + t.caption.slice(1)}</span>
                              {t.href && <span className="max-sm:hidden lg:max-[1439px]:hidden"> · </span>}
                            </>
                          )}
                          {t.href && <span className={cn(LINK, 'whitespace-nowrap')}>{t.action}</span>}
                        </>
                      )}
                    </span>
                  )}
                </span>
              </>
            );
            // Where the third line wraps, tiles align to the top so the three numbers stay on one line.
            const tile = 'flex min-h-[94px] items-center gap-4 rounded-[14px] border border-[var(--border-default)] bg-white px-[18px] py-2.5 lg:max-[1439px]:items-start lg:max-[1439px]:py-3 lg:max-xl:gap-3 lg:max-xl:px-3';
            return (
              <li key={t.label}>
                {t.count.state === 'error' ? (
                  <div className={tile}><BlockError compact what="these numbers" /></div>
                ) : t.href && t.count.state === 'ok' ? (
                  <Link href={t.href} className={cn(tile, 'h-full transition-colors hover:border-site-ink/25 hover:bg-site-paper/60')}>
                    {body}<ArrowRight className="h-5 w-5 shrink-0 text-site-ink2 lg:max-xl:hidden" aria-hidden="true" />
                  </Link>
                ) : (
                  <div className={cn(tile, 'h-full')}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

/* ─────────────── Lead journey ─────────────── */

export async function Journey({ studioId, range, data, can, business }: BlockProps & { business: string }) {
  const [summary, stats] = await Promise.all([data.journeySummary(), data.stats()]);
  if (summary.state === 'denied' || stats.state === 'denied') return <Refused title="Lead journey" section="Leads" />;
  if (summary.state === 'error' || stats.state === 'error') return <Failed title="Lead journey" />;
  const s = summary.data;
  const leads = num(s.totalLeads), members = num(s.memberLeads), allTime = num(stats.data.total);
  // Contacted isn't in the period summary: this is the CURRENT number of leads in "contacted" (LeadStats.byStatus), whatever
  // the date range, as on Analytics. Every other stage is a period count. (API gap; BACKEND-NEEDS.md.)
  const contactedNow = num(stats.data.byStatus?.contacted);
  const stage = (status: LeadStatus, count: number) => ({ label: LEAD_STATUS_LABELS[status], count, href: leadsHref(studioId, { statuses: status }) });
  const words = headline(leads, members);

  return (
    <LeadJourneyCard
      className="px-[21px] sm:px-[21px]" // its text lines up with the other cards' (20px inside their 1px border)
      pill={`${range.label} · ${business}`}
      period={range.label}
      headline={leads === 0 ? undefined : words.text}
      accent={leads === 0 ? undefined : words.accent}
      times={[['First reply', s.avgResponseTimeLapseSecs], ['Lead → trial', s.leadToTrialTimeLapseSecs], ['Trial → member', s.trialToMemberTimeLapseSecs]]}
      stages={[
        stage('new', num(s.newLeads)),
        { ...stage('contacted', contactedNow), tip: `${fmt(contactedNow)} in Contacted right now, whatever the date range · open the list` },
        stage('trial_booked', num(s.trialBookedLeads)),
        stage('member', members),
      ]}
      rates={[`${pct(s.connectionRate)}% connected`, `${pct(s.conversionRate)}% booked`, `${pct(s.trialToMemberRate)}% became members`]}
      paused={stage('paused', num(s.pausedLeads))}
      dropped={stage('dropped', num(s.droppedLeads))}
      empty={leads > 0 ? undefined : (
        <div className="my-3 flex min-h-[132px] flex-col items-center justify-center gap-3 rounded-[16px] bg-[#EFEDEA] px-4 py-5 text-center">
          <p className="text-[15px] text-site-ink2">No leads in this period yet. Share a campaign link to start.</p>
          {can('campaigns') && <Link href={`/admin/studios/${studioId}/campaigns`} className={buttonClass('secondary', 'md')}>View campaigns</Link>}
        </div>
      )}
      footer={
        <>
          All time: {fmt(allTime)} {allTime === 1 ? 'lead' : 'leads'}
          {can('pipeline') && <> · <Link href={`/admin/studios/${studioId}/pipeline`} className={LINK}>Open pipeline →</Link></>}
        </>
      }
    />
  );
}

/* ─────────────── Daily leads ─────────────── */

export async function Daily({ data }: BlockProps) {
  const daily = await data.daily();
  if (daily.state === 'denied') return <Refused title="Daily leads" section="Leads" />;
  if (daily.state === 'error') return <Failed title="Daily leads" />;
  const { points, empty } = dailyPoints(daily.data);
  return (
    <Card noPadding className="h-full">
      <div className="px-5 pb-3 pt-4">
        <Head title="Daily leads" right={
          <ul className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[14px] text-site-ink/75" aria-label="Legend">
            <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3.5 w-3.5 rounded-[3px] bg-[#BBD5F8]" />Connected leads</li>
            <li className="flex items-center gap-2"><span aria-hidden="true" className="h-[2.5px] w-[18px] rounded-full bg-[#2F9E57]" />Conversions</li>
            <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3.5 w-3.5 rounded-[3px] bg-site-ink/[0.1]" />Messages sent <span className="text-site-ink/50">(own scale)</span></li>
          </ul>
        } />
        {empty ? <Empty tall>No activity in this period.</Empty> : <div className="mt-4"><DailyChart variant="dashboard" points={points} /></div>}
      </div>
    </Card>
  );
}

/* ─────────────── Recent leads ─────────────── */

const SOURCE_ICON: Record<string, React.ElementType> = { referral: Users, 'walk-in': DoorOpen, website: Globe };

/** The official logo when we have one, else a plain icon, named by a tooltip and for screen readers. */
function SourceMark({ source, size = 22 }: { source: string; size?: number }) {
  const { label, logo } = sourceInfo(source);
  const Icon = SOURCE_ICON[source.trim().toLowerCase()] ?? Link2;
  return (
    <Tooltip label={label}>
      <span className="grid shrink-0 place-items-center" style={{ width: size, height: size }}>
        {logo ? <BrandLogo name={logo} size={size} /> : <Icon role="img" aria-label={label} style={{ width: size - 2, height: size - 2 }} className="text-site-ink2" strokeWidth={1.7} />}
      </span>
    </Tooltip>
  );
}

export async function Recent({ studioId, data, zone }: BlockProps & { zone?: string }) {
  const recent = await data.recent();
  if (recent.state === 'denied') return <Refused title="Recent leads" section="Leads" />;
  if (recent.state === 'error') return <Failed title="Recent leads" />;
  const leads = recent.data;
  return (
    <Card noPadding className="h-full">
      <div className="px-5 pb-2 pt-4">
        <Head title="Recent leads" right={<Link href={leadsHref(studioId)} className={cn(LINK, 'text-[14px]')}>View all leads</Link>} />
        {leads.length === 0 ? <Empty tall>No leads yet.</Empty> : (
          <ul className="mt-3">
            {leads.map((l) => {
              const who = recentName(l.name);
              return (
                <li key={l.id} className="border-t border-[var(--border-default)]">
                  <Link href={`/admin/studios/${studioId}/leads/${l.id}`} className="-mx-2 flex h-[48px] items-center gap-2.5 rounded-[10px] px-2 transition-colors hover:bg-site-paper">
                    {who.known
                      ? <InitialsTile name={who.name} className="h-8 w-8 rounded-[8px] text-[13px] font-semibold" />
                      : <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-site-sand text-[14px] font-semibold text-site-ink2">?</span>}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold leading-5 text-site-ink2">{who.name}</span>
                      <span className="block text-[12px] leading-4 text-site-ink/60 sm:hidden">{agoWords(l.createdAt, zone)}</span>
                    </span>
                    {l.source ? <SourceMark source={l.source} /> : <span aria-label="No source" className="w-[22px] shrink-0 text-center text-site-ink/40">—</span>}
                    <span className="flex shrink-0 justify-center sm:w-[104px]"><StatusPill status={l.status} large /></span>
                    <span className="w-[72px] shrink-0 whitespace-nowrap text-right text-[13px] text-site-ink/65 max-sm:hidden">{agoWords(l.createdAt, zone)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

/* ─────────────── Where leads come from · Top campaigns ─────────────── */

export async function LeadSources({ studioId, range, data }: BlockProps) {
  const summary = await data.sourcesSummary();
  if (summary.state === 'denied') return <Refused title="Where leads come from" section="Leads" />;
  if (summary.state === 'error') return <Failed title="Where leads come from" />;
  const rows = sourceRows(summary.data.byPlatform);
  const cols = 'grid grid-cols-[22px_minmax(0,1fr)_52px_38px_58px] items-center gap-2.5 max-[379px]:grid-cols-[22px_minmax(0,1fr)_36px_36px_56px] max-[379px]:gap-2 sm:grid-cols-[22px_minmax(84px,128px)_minmax(24px,1fr)_48px_64px] sm:gap-3 lg:max-xl:grid-cols-[22px_92px_minmax(24px,1fr)_36px_64px] lg:max-xl:gap-2.5';
  return (
    <Card noPadding className="h-full">
      <div className="px-5 pb-3 pt-4">
        <Head title="Where leads come from" pill={range.label} pillClassName="lg:max-xl:hidden" />
        {rows.length === 0 ? <Empty>No leads in this period.</Empty> : (
          <>
            <div className={cn(cols, 'mt-3 pb-1.5 text-[13px] text-site-ink/55')} aria-hidden="true">
              <span /><span>Source</span><span /><span className="text-right">Leads</span><span className="text-right">Converted</span>
            </div>
            <ul>
              {rows.map((r) => {
                const { label } = sourceInfo(r.source);
                return (
                  <li key={r.source} className="border-t border-[var(--border-default)]">
                    {/* The Leads page filters by source, so each row opens that list for the same period. */}
                    <Link href={leadsHref(studioId, { source: r.source, ...leadsPeriod(range) })} className={cn(cols, '-mx-2 h-11 rounded-[10px] px-2 text-[15px] text-site-ink2 transition-colors hover:bg-site-paper')}
                      aria-label={`${label}: ${fmt(r.leads)} leads, ${r.rate}% converted`}>
                      <SourceMark source={r.source} />
                      <span className="truncate">{label}</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-site-ink/[0.06]"><span className="block h-full rounded-full bg-site-ink" style={{ width: `${Math.max(3, Math.round(r.share * 100))}%` }} /></span>
                      <span className="text-right font-semibold tabular-nums">{fmt(r.leads)}</span>
                      <span className="text-right tabular-nums text-site-ink/60">{r.rate}%</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Card>
  );
}

export async function TopCampaigns({ studioId, range, data, can }: BlockProps) {
  if (!can('campaigns')) return <Refused title="Top campaigns" section="Campaigns" />;
  const [summary, campaigns] = await Promise.all([data.sourcesSummary(), data.campaigns()]);
  // Period numbers come from the analytics summary. A role without Leads doesn't get them, so it sees the all-time counts; a
  // failed summary is an error, not a quiet switch to all-time.
  if (campaigns.state === 'denied') return <Refused title="Top campaigns" section="Campaigns" />;
  const period = summary.state === 'ok' ? summary.data.byCampaign : undefined;
  if (summary.state === 'error' || (campaigns.state === 'error' && !period?.length)) return <Failed title="Top campaigns" />;
  const { allTime, rows } = campaignRows(period, campaigns.state === 'ok' ? campaigns.data : []);
  const cols = allTime ? 'grid grid-cols-[minmax(0,1fr)_64px] items-center gap-3'
    : 'grid grid-cols-[minmax(0,1fr)_56px_88px_52px] items-center gap-3 lg:max-xl:grid-cols-[minmax(0,1fr)_40px_78px_36px] lg:max-xl:gap-2';
  return (
    <Card noPadding className="h-full">
      <div className="px-5 pb-3 pt-4">
        <Head title="Top campaigns" pill={allTime ? 'All time' : range.label} pillClassName={allTime ? undefined : 'lg:max-xl:hidden'} right={<Link href={`/admin/studios/${studioId}/campaigns`} className={cn(LINK, 'text-[14px]')}>View campaigns</Link>} />
        {rows.length === 0 ? <Empty>No campaigns yet.</Empty> : (
          <>
            <div className={cn(cols, 'mt-3 pb-1.5 text-[13px] text-site-ink/55', !allTime && 'max-sm:hidden')} aria-hidden="true">
              <span>Campaign</span><span className="text-right">Leads</span>{!allTime && <><span className="text-right">Conversions</span><span className="text-right">Rate</span></>}
            </div>
            <ul>
              {rows.map((r) => (
                <li key={r.id} className="border-t border-[var(--border-default)]">
                  <Link href={`/admin/studios/${studioId}/campaigns/${r.id}`} className={cn(cols, '-mx-2 min-h-11 rounded-[10px] px-2 py-1 text-[15px] text-site-ink2 transition-colors hover:bg-site-paper', !allTime && 'max-sm:block max-sm:py-2')}
                    aria-label={allTime ? `${r.name}: ${fmt(r.leads)} leads, all time` : `${r.name}: ${fmt(r.leads)} leads, ${fmt(r.conversions ?? 0)} conversions, ${r.rate}%`}>
                    <span className="line-clamp-2 leading-[18px]">{r.name}</span>
                    <span className={cn('text-right font-semibold tabular-nums', !allTime && 'max-sm:hidden')}>{fmt(r.leads)}</span>
                    {!allTime && (
                      <>
                        <span className="text-right tabular-nums max-sm:hidden">{fmt(r.conversions ?? 0)}</span>
                        <span className="text-right tabular-nums text-site-ink/60 max-sm:hidden">{r.rate}%</span>
                        <span className="mt-0.5 block text-[13px] tabular-nums text-site-ink/60 sm:hidden">{fmt(r.leads)} {r.leads === 1 ? 'lead' : 'leads'} · {fmt(r.conversions ?? 0)} {r.conversions === 1 ? 'conversion' : 'conversions'} · {r.rate}%</span>
                      </>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Card>
  );
}

/* ─────────────── Pieces ─────────────── */

function Head({ title, pill, pillClassName, right }: { title: string; pill?: string; pillClassName?: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <h3 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">{title}</h3>
        {pill && <span className={cn('inline-flex h-6 items-center rounded-full bg-site-ink/[0.05] px-2.5 text-[13px] text-site-ink/65', pillClassName)}>{pill}</span>}
      </div>
      {right}
    </div>
  );
}

function Empty({ children, tall }: { children: React.ReactNode; tall?: boolean }) {
  return <p className={cn('grid place-items-center text-center text-[14px] text-site-ink/55', tall ? 'min-h-[222px]' : 'min-h-[132px]')}>{children}</p>;
}

/** A card whose data this user's role doesn't include: say so, never show zeros. */
function Refused({ title, section }: { title: string; section: 'Leads' | 'Campaigns' }) {
  return (
    <Card noPadding className="h-full">
      <div className="px-5 py-4">
        <Head title={title} />
        <p className="py-7 text-center text-[13px] text-site-ink/55">{noAccess(section)}</p>
      </div>
    </Card>
  );
}

function Failed({ title }: { title: string }) {
  return (
    <Card noPadding className="h-full">
      <div className="px-5 py-4">
        <Head title={title} />
        <div className="grid min-h-[150px] place-items-center"><BlockError compact what="these numbers" className="justify-center" /></div>
      </div>
    </Card>
  );
}
