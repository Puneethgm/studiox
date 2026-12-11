import Link from 'next/link';
import {
  ArrowRight, ArrowDown, ArrowUp, Building2, CalendarDays, ChevronDown, CircleAlert, Crown, Layers, Mail, Plus,
  Sparkles, Sprout, Store, TrendingUp,
} from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Pagination } from '@/components/ui/Pagination';
import { HeaderActions } from '@/components/HeaderActions';
import { PaperHills, SkyCloud, SkyLayers } from '@/components/site/Sky';
import { brandInitials } from '@/lib/color';
import { cn } from '@/lib/cn';
import { StatCard } from '@/components/ui/StatCard';
import { Badge } from '@/components/ui/Badge';
import { buttonClass } from '@/components/ui/Button';
import { requireSession, serverFetch } from '@/lib/auth';
import { greetingFor } from '@/lib/datetime';
import type { Campaign, Conversation, Lead, Studio } from '@/lib/types';
import { StudioFilters } from './StudioFilters';
import { BusinessRowMenu } from './BusinessRowMenu';
import { DownloadReportModal } from './DownloadReportModal';
import { AiAccessBadge } from './AiAccessBadge';
import { AreaLine, CHART, Columns, Donut, Sparkline } from './charts';
import { ChartTips } from './ChartTips';
import { TrendChartFit } from './TrendChartFit';

// Platform overview for super admins. "Studio" in code = business.

interface SearchParams { page?: string; search?: string; status?: string; aiReplies?: string; range?: string }
interface LlmStat { count: number; date: string }

const PAGE_SIZE = 10;
const DAY = 86_400_000;
const PLAN_ORDER = ['starter', 'grow', 'scale', 'enterprise'];
const PLAN_ICON: Record<string, React.ElementType> = { starter: Sprout, grow: TrendingUp, scale: Building2, enterprise: Crown };
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');
const aiOn = (s: Studio) => s.aiAccessEnabled !== false;
const managed = (s: Studio) => s.managedBy1Hero !== false;
const ms = (iso?: string) => (iso ? Date.parse(iso) || 0 : 0);
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function ago(at: number) {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 60) return m < 1 ? 'just now' : rtf.format(-m, 'minute');
  if (m < 1440) return rtf.format(-Math.round(m / 60), 'hour');
  return rtf.format(-Math.round(m / 1440), 'day');
}
/** % change vs the previous period, or null when there's nothing to compare with. */
const change = (cur: number, prev: number) => (prev ? Math.round(((cur - prev) / prev) * 100) : null);
/** An optional source that fails shows as empty instead of failing the page. */
const soft = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

export default async function BusinessesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const me = await requireSession();
  const { studios } = await serverFetch<{ studios: Studio[] }>('/api/v1/admin/studios');

  // ── Period: last 7 (or 30) days, compared with the same length before it ──
  const days = sp.range === '30' ? 30 : 7;
  const now = Date.now();
  const endDay = new Date(now); endDay.setHours(23, 59, 59, 999);
  const end = endDay.getTime();
  const start = end + 1 - days * DAY, prevStart = start - days * DAY;
  const dayLabels = Array.from({ length: days }, (_, i) => new Date(start + i * DAY).toLocaleDateString('en', { month: 'short', day: 'numeric' }));
  const isoDay = (x: number) => new Date(x).toISOString().slice(0, 10);
  const slot = (x: number) => Math.min(days - 1, Math.floor((x - start) / DAY));
  const perDay = (times: number[]) => {
    const out = new Array<number>(days).fill(0);
    for (const x of times) if (x >= start && x <= end) out[slot(x)]! += 1;
    return out;
  };
  const inPrev = (x: number) => x >= prevStart && x < start;

  // ponytail: whole lists in one request each (fine for hundreds of leads); switch to server-side counts when it grows.
  const [leadsRes, llmRes, campaignsRes, convLists] = await Promise.all([
    soft(serverFetch<{ leads: Lead[] }>('/api/v1/admin/leads?limit=2000'), { leads: [] as Lead[] }),
    soft(serverFetch<{ stats: LlmStat[] }>(`/api/v1/admin/llm-stats?from=${isoDay(prevStart)}&to=${isoDay(end)}`), { stats: [] as LlmStat[] }),
    soft(serverFetch<{ campaigns: Campaign[] }>('/api/v1/admin/campaigns'), { campaigns: [] as Campaign[] }),
    Promise.all(studios.map((s) => soft(serverFetch<{ conversations: Conversation[] }>(`/api/v1/studios/${s.id}/messaging/conversations?limit=500`), { conversations: [] as Conversation[] }))),
  ]);
  const leads = Array.isArray(leadsRes.leads) ? leadsRes.leads : [];
  const llm = Array.isArray(llmRes.stats) ? llmRes.stats : [];
  const campaigns = Array.isArray(campaignsRes.campaigns) ? campaignsRes.campaigns : [];
  const convs = convLists.flatMap((r) => (Array.isArray(r.conversations) ? r.conversations : []));

  // AI replies per day = AI calls logged by the LLM monitor
  const aiDaily = new Array<number>(days).fill(0);
  let aiPrev = 0;
  for (const r of llm) {
    const x = Date.parse(`${r.date}T12:00:00`);
    if (x >= start && x <= end) aiDaily[slot(x)]! += r.count;
    else if (inPrev(x)) aiPrev += r.count;
  }
  const aiTotal = aiDaily.reduce((a, b) => a + b, 0);
  const leadTimes = leads.map((l) => ms(l.createdAt));
  const leadsDaily = perDay(leadTimes);
  const leadsTotal = leadsDaily.reduce((a, b) => a + b, 0);
  const leadsPrev = leadTimes.filter(inPrev).length;
  const convDaily = perDay(convs.map((c) => ms(c.lastMessageAt)));

  // Per business: conversations (by last message) + new leads in the period, last activity, daily activity, trend
  const perBiz = new Map(studios.map((s) => {
    const sl = leads.filter((l) => l.studioId === s.id).map((l) => ms(l.createdAt));
    const sc = convs.filter((c) => c.studioId === s.id).map((c) => ms(c.lastMessageAt));
    const both = [...sl, ...sc];
    const activity = perDay(both);
    return [s.id, {
      conversations: sc.filter((x) => x >= start && x <= end).length,
      leads: sl.filter((x) => x >= start && x <= end).length,
      last: Math.max(0, ...both),
      activity,
      trend: change(activity.reduce((a, b) => a + b, 0), both.filter(inPrev).length),
    }];
  }));

  const name = label(me.username || me.email.split('@')[0] || '');
  const greeting = greetingFor(new Date().getHours());
  const total = studios.length;
  const open = studios.filter((s) => s.active).length;
  const ai = studios.filter(aiOn).length;
  const isNew = (s: Studio) => now - ms(s.createdAt) < 7 * DAY;
  const fresh = studios.filter(isNew).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const plans = Object.entries(
    studios.reduce<Record<string, number>>((m, s) => { const k = s.subscriptionTier || 'no_plan'; m[k] = (m[k] ?? 0) + 1; return m; }, {}),
  ).sort(([a], [b]) => (PLAN_ORDER.indexOf(a) + 1 || 99) - (PLAN_ORDER.indexOf(b) + 1 || 99));
  const top = studios.map((s) => ({ s, n: perBiz.get(s.id)!.conversations })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3);

  let list = studios;
  if (sp.search) {
    const q = sp.search.toLowerCase();
    list = list.filter((s) => [s.name, s.slug, s.contactEmail].some((v) => v?.toLowerCase().includes(q)));
  }
  if (sp.status) list = list.filter((s) => s.active === (sp.status === 'active'));
  if (sp.aiReplies) list = list.filter((s) => aiOn(s) === (sp.aiReplies === 'on'));
  const page = Math.max(1, Number(sp.page) || 1);
  const rows = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  /** Same address with some params changed (always back to page 1). */
  const href = (patch: Partial<SearchParams>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, page: undefined, ...patch })) if (v) p.set(k, v);
    const q = p.toString();
    return q ? `/admin/studios?${q}` : '/admin/studios';
  };

  const paused = studios.filter((s) => managed(s) && !aiOn(s));
  const needs: { key: string; icon: React.ElementType; text: string; action: string; href: string }[] = [
    ...studios.filter((s) => !s.active && managed(s)).map((s) => ({ key: `closed-${s.id}`, icon: Store, text: `${s.name} is closed`, action: 'Review', href: `/admin/studios/${s.id}` })),
    ...studios.filter((s) => s.subscriptionTier === 'past_due').map((s) => ({ key: `due-${s.id}`, icon: CircleAlert, text: `${s.name}'s payment is past due`, action: 'Review', href: `/admin/studios/${s.id}` })),
    ...(paused.length ? [{ key: 'ai', icon: Sparkles, text: `AI replies paused for ${paused.length} ${paused.length === 1 ? 'business' : 'businesses'}`, action: 'Turn on', href: href({ status: undefined, aiReplies: 'off' }) }] : []),
    ...studios.filter((s) => managed(s) && !s.contactEmail).map((s) => ({ key: `mail-${s.id}`, icon: Mail, text: `${s.name} has no contact email`, action: 'Add email', href: `/admin/studios/${s.id}/settings` })),
  ];

  // Recent activity: only what the data records (businesses added, campaigns created, today's new leads). There's no admin audit log yet.
  const byId = new Map(studios.map((s) => [s.id, s]));
  const activity = [
    ...studios.map((s) => ({ key: `s-${s.id}`, at: ms(s.createdAt), dot: CHART.open, text: `${s.name} was added` })),
    ...campaigns.map((c) => ({ key: `c-${c.id}`, at: ms(c.createdAt), dot: CHART.campaign, text: `Campaign “${c.name}” created for ${byId.get(c.studioId)?.name ?? 'a business'}` })),
    // Today's new leads per business, stamped at the latest one.
    ...studios.flatMap((st) => {
      const today = leads.filter((l) => l.studioId === st.id && ms(l.createdAt) >= end + 1 - DAY).map((l) => ms(l.createdAt));
      return today.length ? [{ key: `l-${st.id}`, at: Math.max(...today), dot: CHART.leads, text: `${today.length} new ${today.length === 1 ? 'lead' : 'leads'} for ${st.name} today` }] : [];
    }),
  ].filter((e) => e.at).sort((a, b) => b.at - a.at).slice(0, 4);

  const headline = total === 0 ? <>No businesses yet.</>
    : open === total ? <>{total === 1 ? 'Your business is' : `All ${total} businesses are`} <OpenWord />.</>
    : <>{open} of {total} {total === 1 ? 'business is' : 'businesses are'} <OpenWord />.</>;
  const period = `previous ${days} days`;

  return (
    <ChartTips className="space-y-4 pb-4">
      <HeaderActions>
        <StudioFilters status={sp.status} aiReplies={sp.aiReplies} />
        <DownloadReportModal studios={studios.map((s) => ({ id: s.id, name: s.name }))} />
        <Link href="/admin/studios/new" aria-label="Add business" className={buttonClass('primary', 'md', 'px-2.5 sm:px-4')}>
          <Plus className="h-[18px] w-[18px]" /><span className="hidden sm:inline">Add business</span>
        </Link>
      </HeaderActions>

      {/* ── Sky hero: the floating top bar sits over its top edge ── */}
      <section className="relative isolate -mx-2 overflow-clip rounded-[24px] px-5 pb-12 pt-[88px] sm:-mx-4 sm:px-10 lg:-mx-6 lg:px-14">
        <SkyLayers />
        <SkyCloud variant={1} className="-left-[150px] -top-[60px] w-[360px]" />
        <SkyCloud variant={2} className="-right-[170px] top-[36px] hidden w-[380px] sm:block" />
        <PaperHills className="h-[72px]" />
        <span className="inline-flex h-7 items-center rounded-full bg-site-butter px-3 text-[13px] font-medium text-site-ink">Platform overview</span>
        <h2 className="mt-3 max-w-[760px] font-display text-[28px] font-normal leading-[1.08] tracking-[-0.02em] text-site-ink2 sm:text-[32px] lg:text-[36px]">
          {greeting}, {name}.<br />{headline}
        </h2>
        <p className="mt-3 text-[15px] leading-6 text-site-ink/60 sm:text-[16px]">
          {ai} with AI replies on · {fresh.length} joined this week
        </p>
        <Street studios={studios} />
      </section>

      {/* ── Four stat cards, overlapping the hero's bottom edge ── */}
      <div className="relative z-10 !-mt-10 grid gap-4 sm:grid-cols-2 min-[1400px]:grid-cols-4">
        <StatCard tint="bg-site-blush" icon={Building2} title="Businesses" value={total}>
          <span className="mt-1.5 inline-flex h-6 items-center rounded-full bg-white/80 px-2.5 text-[12px] text-site-ink">{open} open · {total - open} closed</span>
        </StatCard>
        <StatCard tint="bg-site-mint" icon={Sparkles} title="AI replies on" value={ai} of={total} side={<Ring value={pct(ai, total)} />} />
        <StatCard tint="bg-site-butter" icon={Layers} title="Plans"
          foot={<p className="mt-2 text-[12px] leading-[17px] text-site-ink/70">{plans.map(([k, n]) => `${label(k)} ${n}`).join(' · ') || 'No plans yet'}</p>}>
          <div className="mt-2.5 flex h-2.5 gap-1" role="img" aria-label={plans.map(([k, n]) => `${label(k)} ${n}`).join(', ')}>
            {plans.map(([k, n], i) => (
              <span key={k} data-tip={`${label(k)}\n${n} of ${total} businesses`} className={cn('rounded-full', ['bg-site-ink2', 'bg-site-ink2/70', 'bg-site-ink2/45', 'bg-site-ink2/25', 'bg-white'][Math.min(i, 4)])} style={{ flexGrow: n }} />
            ))}
          </div>
        </StatCard>
        <StatCard tint="bg-site-sky" icon={CalendarDays} title="New this week" value={fresh.length}>
          <div className="mt-1.5 flex h-6 min-w-0 items-center gap-2 text-[13px] text-site-ink">
            {fresh[0] ? (
              <>
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px] bg-white/80 text-[12px] font-medium">{brandInitials(fresh[0].name)}</span>
                <span className="truncate">{fresh[0].name}{fresh.length > 1 && ` +${fresh.length - 1}`}</span>
              </>
            ) : <span className="text-site-ink/60">No new businesses</span>}
          </div>
        </StatCard>
      </div>

      {/* ── Business intelligence ── */}
      <Panel inline title="Business intelligence" sub="Platform-wide performance and health across all businesses" right={<RangePicker days={days} href={href} />}>
        <div className="mt-3 grid gap-3 md:grid-cols-2 min-[1400px]:grid-cols-[1.12fr_1fr_1fr_1.12fr]">
          <Tile title="Business health">
            <div className="mt-3 flex items-center gap-4">
              <Donut size={88} stroke={13} parts={[{ value: open, color: CHART.open, label: 'Open' }, { value: total - open, color: CHART.closed, label: 'Closed' }]}>
                <span><span className="block font-display text-[26px] leading-none text-site-ink2">{total}</span><span className="text-[12px] text-site-ink/60">Total</span></span>
              </Donut>
              <Legend rows={[['Open', open, CHART.open], ['Closed', total - open, CHART.closed]]} total={total} />
            </div>
          </Tile>
          <Tile title="AI replies">
            <Metric value={aiTotal} trend={change(aiTotal, aiPrev)} period={period} />
            <div className="mt-3"><AreaLine values={aiDaily} labels={dayLabels} name="AI replies" /></div>
          </Tile>
          <Tile title="Leads">
            <Metric value={leadsTotal} trend={change(leadsTotal, leadsPrev)} period={period} />
            <div className="mt-3"><Columns values={leadsDaily} labels={dayLabels} name="Leads" /></div>
          </Tile>
          <Tile title="Plan distribution">
            <div className="mt-3 flex items-center gap-4">
              <Donut size={88} stroke={13} parts={plans.map(([k, n]) => ({ value: n, color: CHART.plans[k] ?? CHART.otherPlan, label: label(k) }))}>
                <SiteIcon icon={Layers} className="h-7 w-7 dark:text-zinc-100" />
              </Donut>
              <Legend rows={plans.map(([k, n]) => [label(k), n, CHART.plans[k] ?? CHART.otherPlan])} total={total} />
            </div>
          </Tile>
        </div>
      </Panel>

      {/* ── Business performance ── */}
      <Panel id="performance" title="Business performance" sub="How each business is performing across key metrics">
        {total === 0 ? (
          <EmptyState icon={<Building2 className="h-8 w-8" />} title="No businesses yet" description="Add the first business to onboard a customer onto the platform."
            action={<Link href="/admin/studios/new" className={buttonClass('primary', 'md')}><Plus className="h-4 w-4" />Add business</Link>} />
        ) : list.length === 0 ? (
          <EmptyState icon={<Building2 className="h-8 w-8" />} title="No businesses match" description="Clear the filters to see every business." />
        ) : (
          <div className="mt-5" role="table" aria-label="Business performance">
            <div role="row" className={cn(COLS, 'h-10 rounded-[12px] bg-site-paper px-3 text-[14px] text-site-ink/60 dark:bg-white/5 dark:text-zinc-400')}>
              <span role="columnheader">Business</span>
              <span role="columnheader" className="hidden md:block">Plan</span>
              <span role="columnheader">AI replies</span>
              <span role="columnheader" className="hidden text-right md:block" data-tip={`Conversations\nWith messages in the last ${days} days`}>Conversations</span>
              <span role="columnheader" className="hidden text-right md:block" data-tip={`Leads\nNew in the last ${days} days`}>Leads</span>
              <span role="columnheader" className="hidden text-right xl:block">Campaigns</span>
              <span role="columnheader" className="hidden pl-4 xl:block">Activity</span>
              <span role="columnheader" className="hidden min-[1400px]:block"><span className="sr-only">Trend</span></span>
              <span role="columnheader" className="sr-only">Actions</span>
            </div>
            {rows.map((s) => <Row key={s.id} s={s} d={perBiz.get(s.id)!} isNew={isNew(s)} days={days} />)}
          </div>
        )}
        {list.length > PAGE_SIZE && <Pagination total={list.length} pageSize={PAGE_SIZE} page={page} />}
      </Panel>

      {/* ── Trend + top performers ── */}
      <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Panel title="Conversation & lead trend" sub={`Conversations (by last message) and new leads per day, last ${days} days`} small>
          <div className="mt-4 flex gap-5 text-[13px] text-site-ink">
            <Key color={CHART.conversations} name="Conversations" line /><Key color={CHART.leads} name="Leads" />
          </div>
          <div className="-mx-1 mt-3 overflow-x-auto px-1">
            <div className="min-w-[520px]"><TrendChartFit labels={dayLabels} line={{ name: 'Conversations', values: convDaily }} bars={{ name: 'Leads', values: leadsDaily }} /></div>
          </div>
        </Panel>
        <Panel title="Top performing businesses" sub={`By conversations, last ${days} days`} small
          right={<Link href="#performance" className="inline-flex shrink-0 items-center gap-1 text-[14px] text-site-ink/70 hover:text-site-ink2">View all <ArrowRight className="h-4 w-4" /></Link>}>
          {top.length === 0 ? <p className="mt-6 text-[15px] text-site-ink/60">No conversations in this period yet.</p> : (
            <ul className="mt-6 space-y-4">
              {top.map(({ s, n }, i) => (
                <li key={s.id} data-tip={`${s.name}\n${n} conversations, last ${days} days`} className="grid grid-cols-[22px_40px_minmax(0,1.4fr)_minmax(0,1fr)_36px] items-center gap-3">
                  <span className="grid place-items-center">{i === 0 && <Crown className="h-5 w-5 text-site-ink2 dark:text-zinc-100" aria-label="Top business" />}</span>
                  <Initials name={s.name} />
                  <span className="truncate text-[15px] font-medium text-site-ink2" title={s.name}>{s.name}</span>
                  <span className="h-1.5 rounded-full" style={{ width: `${Math.max(6, (n / top[0]!.n) * 100)}%`, background: CHART.conversations }} />
                  <span className="text-right text-[15px] tabular-nums text-site-ink2">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* ── Needs you · Recent activity · Grow your network ── */}
      <div className="grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Panel small title={<>Needs you{needs.length > 0 && <Badge className="ml-2.5 align-[3px] font-sans tracking-normal">{needs.length}</Badge>}</>}>
          {needs.length === 0 ? <p className="mt-4 text-[15px] text-site-ink/60">You&apos;re all caught up. Every business is open and set up.</p> : (
            <ul className="mt-3">
              {needs.map(({ key, icon: Icon, text, action, href: to }) => (
                <li key={key} className="flex min-h-[60px] items-center gap-3 border-b border-[var(--border-default)] py-2.5 last:border-b-0">
                  <SiteIcon icon={Icon} className="h-[26px] w-[26px] dark:text-zinc-100" />
                  <span className="line-clamp-2 min-w-0 flex-1 text-[14px] leading-5 text-site-ink2 dark:text-zinc-200">{text}</span>
                  <Link href={to} className={buttonClass('primary', 'md', 'shrink-0')}>{action}</Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel small title="Recent activity">
          {activity.length === 0 ? <p className="mt-4 text-[15px] text-site-ink/60">Nothing yet.</p> : (
            <ul className="mt-3">
              {activity.map((e) => (
                <li key={e.key} className="flex min-h-[60px] items-center gap-3 border-b border-[var(--border-default)] py-2.5 last:border-b-0">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: e.dot }} aria-hidden="true" />
                  <span className="line-clamp-2 min-w-0 flex-1 text-[14px] leading-5 text-site-ink2 dark:text-zinc-200">{e.text}</span>
                  <span className="shrink-0 text-[13px] text-site-ink/50">{ago(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <section className="site-shadow-block relative isolate min-h-[240px] overflow-clip rounded-[24px] bg-site-blush/70 p-6 md:col-span-2 xl:col-span-1">
          <h2 className="font-display text-[26px] font-normal leading-tight tracking-[-0.02em] text-site-ink2">Grow your network</h2>
          <p className="mt-2 max-w-[210px] text-[14px] leading-5 text-site-ink/70">Add more businesses and manage them all in one place.</p>
          <Link href="/admin/studios/new" className={buttonClass('primary', 'md', 'mt-5')}>
            <Plus className="h-[18px] w-[18px]" />Add business
          </Link>
          <img src="/assets/needs-you-woman.webp" alt="" width={560} height={352} className="pointer-events-none absolute -bottom-3 -right-6 -z-10 w-[250px] select-none" />
        </section>
      </div>
    </ChartTips>
  );
}

/* ─────────────── Building blocks ─────────────── */

function OpenWord() {
  return <em className="text-site-pulse">open</em>;
}

function Panel({ id, title, sub, right, small, inline, children }: { id?: string; title: React.ReactNode; sub?: string; right?: React.ReactNode; small?: boolean; inline?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} className="site-shadow-block scroll-mt-24 rounded-[24px] bg-[var(--bg-card)] px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className={cn('min-w-0 flex-1 basis-[240px]', inline && 'xl:flex xl:items-baseline xl:gap-4')}>
          <h2 className={cn('font-display font-normal leading-tight tracking-[-0.02em] text-site-ink2 dark:text-white', small ? 'text-[24px]' : 'text-[26px] sm:text-[28px]')}>{title}</h2>
          {sub && <p className={cn('mt-0.5 text-[14px] text-site-ink/60', inline && 'xl:mt-0')}>{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Tile({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[18px] border border-[var(--border-default)] bg-[var(--bg-card)] px-4 py-3 shadow-card">
      <h3 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2 dark:text-white">{title}</h3>
      {children}
    </div>
  );
}

function Metric({ value, trend, period }: { value: number; trend: number | null; period: string }) {
  return (
    <div className="mt-1.5 flex items-start justify-between gap-3">
      <span className="font-display text-[32px] leading-none tracking-[-0.02em] text-site-ink2">{value.toLocaleString('en')}</span>
      <span className="text-right">
        <Trend value={trend} chip />
        <span className="mt-0.5 block text-[12px] leading-4 text-site-ink/50">vs {period}</span>
      </span>
    </div>
  );
}

function Trend({ value, chip }: { value: number | null; chip?: boolean }) {
  if (value === null) return <span className={cn('text-[13px] text-site-ink/40', chip && 'inline-flex h-6 items-center')} title="Nothing to compare with">—</span>;
  const up = value > 0, flat = value === 0;
  const Icon = up ? ArrowUp : ArrowDown;
  const body = <>{!flat && <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />}{up ? '+' : ''}{value}%</>;
  if (chip) return <Badge tone={flat ? 'neutral' : up ? 'success' : 'danger'} className="tabular-nums">{body}</Badge>;
  return (
    <span className={cn('inline-flex items-center gap-1 text-[13px] font-medium tabular-nums', flat ? 'text-site-ink/60' : up ? 'text-emerald-700' : 'text-red-600')}>
      {body}
    </span>
  );
}

function Legend({ rows, total }: { rows: [string, number, string][]; total: number }) {
  // More than 4 rows (plans + billing states): the same list, just tighter (12px rows) so the tile stays short.
  const dense = rows.length > 4;
  return (
    <ul className={cn('min-w-0 flex-1', dense ? 'space-y-0.5 text-[12px] leading-4' : 'space-y-1 text-[13px] leading-[18px]')}>
      {rows.map(([k, n, c]) => (
        <li key={k} className="flex min-w-0 items-center gap-2" data-tip={`${k}\n${n} of ${total} (${pct(n, total)}%)`}>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: c }} aria-hidden="true" />
          <span className="flex-1 truncate text-site-ink">{k}</span>
          <span className="whitespace-nowrap tabular-nums text-site-ink/70">{n} ({pct(n, total)}%)</span>
        </li>
      ))}
    </ul>
  );
}

function Key({ color, name, line }: { color: string; name: string; line?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      {line
        ? <span className="relative h-[2px] w-4 rounded-full" style={{ background: color }} aria-hidden="true"><span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white" style={{ background: color }} /></span>
        : <span className="h-2.5 w-2.5 rounded-[3px] ring-1 ring-black/10" style={{ background: color }} aria-hidden="true" />}
      {name}
    </span>
  );
}

function RangePicker({ days, href }: { days: number; href: (p: Partial<SearchParams>) => string }) {
  return (
    <details className="group relative shrink-0">
      <summary className="flex h-10 cursor-pointer list-none items-center gap-2 rounded-[12px] border border-[var(--border-default)] bg-white px-3.5 text-[14px] text-site-ink [&::-webkit-details-marker]:hidden">
        <CalendarDays className="h-4 w-4" strokeWidth={1.8} />Last {days} days<ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="absolute right-0 top-full z-20 mt-1 w-40 rounded-2xl border border-[var(--border-default)] bg-white p-1 shadow-card-hover">
        {[7, 30].map((n) => (
          <Link key={n} href={href({ range: n === 7 ? undefined : '30' })} scroll={false}
            className={cn('flex h-9 items-center rounded-[10px] px-3 text-[14px] hover:bg-site-paper', n === days && 'font-medium')}>
            Last {n} days
          </Link>
        ))}
      </div>
    </details>
  );
}

function Ring({ value }: { value: number }) {
  const r = 20, c = 2 * Math.PI * r;
  return (
    <div className="relative grid h-[52px] w-[52px] shrink-0 place-items-center self-center rounded-full bg-white/70" data-tip={`AI replies on\n${value}% of businesses`}>
      <svg viewBox="0 0 52 52" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="26" cy="26" r={r} fill="none" stroke="white" strokeWidth="5" />
        <circle cx="26" cy="26" r={r} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} className="text-site-ink2" />
      </svg>
      <span className="relative text-[13px] font-medium text-site-ink2">{value}%</span>
    </div>
  );
}

/* ─────────────── Hero street ─────────────── */

// The eight shops in /assets/lush-fitness-studio-streetfront.png (STREET_W×STREET_H):
// centre x and roof-top y, in image pixels. The shop signs are painted
// with generic fitness-category names (decorative only, not tied to real
// studio data); the pins and chips come from the data, same as before.
const STREET_W = 2172;
const STREET_H = 466;
const SHOPS = [[315, 135], [573, 140], [807, 140], [1033, 135], [1274, 140], [1506, 141], [1723, 141], [1935, 141]] as const;

function Street({ studios }: { studios: Studio[] }) {
  const now = Date.now();
  return (
    <div className="relative left-1/2 mt-6 w-[max(100%+40px,680px)] -translate-x-1/2 [container-type:inline-size] sm:w-[calc(100%+64px)] lg:w-[calc(100%+96px)]">
      <img src="/assets/lush-fitness-studio-streetfront.png" alt="" width={STREET_W} height={STREET_H} className="block h-auto w-full select-none" draggable={false} />
      {studios.slice(0, SHOPS.length).map((s, i) => {
        const [x, roof] = SHOPS[i]!;
        const left = `${(x / STREET_W) * 100}%`;
        const chip = !managed(s) ? 'Managed elsewhere' : !s.active ? 'Closed' : now - ms(s.createdAt) < 7 * DAY ? 'New' : null;
        const state = [s.active ? 'Open' : 'Closed', aiOn(s) ? 'AI replies on' : 'AI replies paused', !managed(s) && 'Managed elsewhere', !s.contactEmail && 'No contact email'].filter(Boolean).join(' · ');
        return (
          <div key={s.id} data-tip={`${s.name}\n${state}`}>
            {s.active && managed(s) && aiOn(s) && (
              <span data-tip={`${s.name}\n${state}`} className="absolute flex -translate-x-1/2 -translate-y-full flex-col items-center" style={{ left, top: `${(roof / STREET_H) * 100}%` }} aria-label={`${s.name}: AI replies on`}>
                <span className="grid size-[max(24px,2.85cqw)] place-items-center rounded-full bg-site-mint shadow-[0_4px_10px_-2px_rgba(0,0,0,.18)] ring-2 ring-white/80">
                  <Sparkles className="size-1/2 text-emerald-800" strokeWidth={1.8} />
                </span>
                <span className="h-[max(8px,1.1cqw)] border-l-[1.5px] border-dashed border-site-ink/35" />
              </span>
            )}
            {managed(s) && !s.contactEmail && (
              <span data-tip={`${s.name}\n${state}`} className="absolute grid size-[max(20px,2.5cqw)] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-site-yellow shadow-sm ring-1 ring-black/10"
                style={{ left: `calc(${left} + 4%)`, top: `${((roof + 49) / STREET_H) * 100}%` }} aria-label={`${s.name}: no contact email`}>
                <Mail className="size-1/2 text-site-ink2" strokeWidth={2} />
              </span>
            )}
            {chip && (
              <span data-tip={`${s.name}\n${state}`} className={cn('absolute w-max max-w-[max(84px,12cqw)] -translate-x-1/2 -translate-y-1/2 rounded-full px-[0.85em] py-[0.3em] text-center text-[max(12px,1cqw)] font-medium leading-tight text-site-ink2 shadow-[0_2px_6px_rgba(0,0,0,.14)]', chip === 'New' ? 'bg-site-mint' : 'bg-white')}
                style={{ left, top: '91.8%' }}>
                {chip}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Initials({ name }: { name: string }) {
  return <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-site-butter/70 text-[14px] font-medium text-site-ink2">{brandInitials(name)}</span>;
}

/* ─────────────── Table rows ─────────────── */

// Business · Plan (md) · AI replies · Conversations, Leads (md) · Campaigns, Activity (xl) · Trend (1400px) · menu
const COLS = 'grid items-center gap-x-3 grid-cols-[minmax(0,1fr)_72px_32px] md:grid-cols-[minmax(0,1fr)_116px_80px_104px_56px_32px] xl:grid-cols-[minmax(0,1fr)_116px_80px_104px_56px_84px_124px_32px] min-[1400px]:grid-cols-[minmax(0,1fr)_116px_80px_104px_56px_84px_124px_150px_32px]';

type RowData = { conversations: number; leads: number; last: number; activity: number[]; trend: number | null };

function Row({ s, d, isNew, days }: { s: Studio; d: RowData; isNew: boolean; days: number }) {
  const plan = s.subscriptionTier || 'no_plan';
  const PlanIcon = PLAN_ICON[plan] ?? Layers;
  return (
    <div role="row" className={cn(COLS, 'relative min-h-[60px] rounded-[12px] border-b border-[var(--border-default)] px-3 py-2.5 transition-colors last:border-b-0', managed(s) && 'hover:bg-site-lavender/20 dark:hover:bg-white/5')}>
      <div role="cell" className="flex min-w-0 items-center gap-3">
        <Initials name={s.name} />
        <div className={cn('min-w-0', !managed(s) && 'opacity-70')}>
          <div className="flex min-w-0 items-center gap-2">
            {managed(s) ? (
              <Link href={`/admin/studios/${s.id}`} className="truncate text-[15px] font-medium leading-5 text-site-ink2 after:absolute after:inset-0 after:rounded-[12px] dark:text-white" title={s.name}>{s.name}</Link>
            ) : (
              <span className="truncate text-[15px] font-medium leading-5 text-site-ink2 dark:text-white" title={s.name}>{s.name}</span>
            )}
            {isNew && <Badge tone="success" className="hidden shrink-0 min-[1400px]:inline-flex">New</Badge>}
            {!managed(s) && <Badge className="hidden shrink-0 min-[1400px]:inline-flex">Managed elsewhere</Badge>}
          </div>
          <div className="truncate text-[13px] leading-[18px] text-site-ink/50">
            /{s.slug}<span className="min-[1400px]:hidden">{isNew && ' · New'}{!managed(s) && ' · Managed elsewhere'}</span>
          </div>
        </div>
      </div>
      <div role="cell" className="hidden md:block">
        <Badge><PlanIcon className="h-3.5 w-3.5" strokeWidth={1.8} />{label(plan)}</Badge>
      </div>
      <div role="cell">
        <AiAccessBadge studioId={s.id} serverEnabled={aiOn(s)} />
      </div>
      <div role="cell" className="hidden text-right text-[15px] tabular-nums text-site-ink2 md:block">{d.conversations}</div>
      <div role="cell" className="hidden text-right text-[15px] tabular-nums text-site-ink2 md:block">{d.leads}</div>
      <div role="cell" className="hidden text-right text-[15px] tabular-nums text-site-ink2 xl:block">{s.campaignCount ?? 0}</div>
      <div role="cell" className="hidden truncate pl-4 text-[14px] text-site-ink/70 xl:block">{d.last ? ago(d.last) : '—'}</div>
      <div role="cell" className="relative z-[1] hidden items-center gap-3 min-[1400px]:flex">
        <Sparkline values={d.activity} label={`${s.name}\nLeads + conversations per day, last ${days} days\n${d.activity.join(' · ')}`} />
        <Trend value={d.trend} />
      </div>
      <div role="cell" className="flex justify-end">
        <BusinessRowMenu id={s.id} name={s.name} active={s.active} aiOn={aiOn(s)} managed={managed(s)} />
      </div>
    </div>
  );
}
