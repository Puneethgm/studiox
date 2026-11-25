'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Megaphone,
  Plus,
  Settings as SettingsIcon,
  Activity,
  Users,
  Star,
  Clock,
  TrendingUp,
  AlertTriangle,
  BarChart3,
  ClipboardList,
  Phone,
  MessageCircle,
  Calendar,
  Check,
  ChevronDown,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { StatCard } from '@/components/ui/StatCard';
import dynamic from 'next/dynamic';

// Highcharts' highcharts-3d module patches internal chart classes at
// import time in a way that assumes a browser environment — importing it
// during Next's server render throws "Cannot read properties of
// undefined (reading 'Axis')". next/dynamic with ssr:false keeps both
// Highcharts widgets out of the server bundle entirely; they only ever
// load in the browser.
const StatusDonut = dynamic(() => import('@/components/widgets/StatusDonut').then((m) => m.StatusDonut), {
  ssr: false,
  loading: () => <div className="h-[240px] animate-pulse rounded-2xl bg-zinc-100 dark:bg-white/5" />,
});
import { brandInitials } from '@/lib/color';
import type { Campaign, Lead, LeadStatus, Studio, AnalyticsSummary, DailyAnalyticsPoint } from '@/lib/types';
import { api } from '@/lib/api';
const PerformanceTrendsChart = dynamic(
  () => import('@/components/widgets/PerformanceTrendsChart').then((m) => m.PerformanceTrendsChart),
  { ssr: false, loading: () => <div className="h-[240px] animate-pulse rounded-2xl bg-zinc-100 dark:bg-white/5" /> },
);

type DateRangeValue = { from: string; to: string; label: string };

function todayISO(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

const DASHBOARD_DATE_PRESETS: { key: string; label: string; range: () => DateRangeValue }[] = [
  { key: 'today', label: 'Today', range: () => ({ from: todayISO(), to: todayISO(), label: 'Today' }) },
  { key: '7d', label: 'Last 7 days', range: () => ({ from: todayISO(-6), to: todayISO(), label: 'Last 7 days' }) },
  { key: '30d', label: 'Last 30 days', range: () => ({ from: todayISO(-29), to: todayISO(), label: 'Last 30 days' }) },
];

// Button-triggered popover: preset ranges plus a custom From/To pair —
// mirrors the one on the LLM Monitor page (apps/web/src/app/admin/llm-
// monitoring/page.tsx), adapted to this component's own date state.
function DashboardDateRangeFilter({
  value,
  onChange,
}: {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
}) {
  const [open, setOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(value.from);
  const [customTo, setCustomTo] = useState(value.to);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  function applyCustom() {
    if (!customFrom || !customTo || customFrom > customTo) return;
    onChange({ from: customFrom, to: customTo, label: `${customFrom} – ${customTo}` });
    setOpen(false);
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/5 px-3.5 py-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-200 transition-colors hover:border-zinc-300 dark:hover:border-white/20"
      >
        <Calendar className="h-3.5 w-3.5 text-zinc-400" />
        {value.label}
        <ChevronDown className={cn('h-3.5 w-3.5 text-zinc-400 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 w-64 overflow-hidden rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 shadow-lg">
          <div className="p-1">
            {DASHBOARD_DATE_PRESETS.map((p) => {
              const r = p.range();
              const selected = value.label === r.label;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    onChange(r);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-zinc-700 dark:text-zinc-200 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {p.label}
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-violet-600 dark:text-violet-400" />}
                </button>
              );
            })}
          </div>
          <div className="border-t border-zinc-100 dark:border-white/10 p-3">
            <div className="text-[10px] font-black uppercase tracking-[0.14em] text-zinc-400 mb-2">Custom range</div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customFrom}
                max={customTo}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs text-zinc-700 dark:text-zinc-200 focus:border-violet-500 focus:outline-none"
              />
              <span className="text-xs text-zinc-400">to</span>
              <input
                type="date"
                value={customTo}
                min={customFrom}
                max={todayISO()}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs text-zinc-700 dark:text-zinc-200 focus:border-violet-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={applyCustom}
              className="mt-2 w-full rounded-lg bg-violet-600 py-1.5 text-xs font-bold text-white transition-colors hover:bg-violet-700"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface TrendPoint {
  current: number;
  previous: number;
  pctChange: number;
}

interface LeadStatsTrend {
  totalLeads: TrendPoint;
  newLeads: TrendPoint;
  trialBookings: TrendPoint;
  activeMembers: TrendPoint;
}

interface LeadStats {
  total: number;
  byStatus: Record<LeadStatus, number>;
  trend?: LeadStatsTrend;
}

// Converts a backend TrendPoint into the StatCard `trend` prop — omitted
// entirely (no badge) when current and previous are both 0, since a 0%
// or "+100%" badge off a 0-vs-0 or 0-vs-something comparison is noise, not
// a real signal.
function toCardTrend(p: TrendPoint | undefined): { value: number; direction: 'up' | 'down' } | undefined {
  if (!p || (p.current === 0 && p.previous === 0)) return undefined;
  return { value: Math.round(p.pctChange), direction: p.pctChange >= 0 ? 'up' : 'down' };
}

interface DashboardClientProps {
  studio: Studio;
  campaigns: Campaign[];
  initialLeads: Lead[];
  initialLeadsTotal: number;
  initialStats: LeadStats;
  remindersDueCount: number;
  adminName: string;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

const statusTone = {
  new: 'info',
  contacted: 'brand',
  trial_booked: 'warning',
  member: 'success',
  dropped: 'neutral',
} as const;

function formatConversionHealth(totalLeads: number, trialBookedLeads: number) {
  if (totalLeads <= 0) {
    return '0%';
  }
  return `${Math.round((trialBookedLeads / totalLeads) * 100)}%`;
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return '0m';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = mins / 60;
  if (hours < 24) return `${hours.toFixed(1)}h`;
  const days = hours / 24;
  return `${days.toFixed(1)}d`;
}

export default function DashboardClient({
  studio,
  campaigns,
  initialLeads,
  initialLeadsTotal,
  initialStats,
  remindersDueCount,
  adminName,
}: DashboardClientProps) {
  const [dateRange, setDateRange] = useState<DateRangeValue>(DASHBOARD_DATE_PRESETS[2]!.range());
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [dailyAnalytics, setDailyAnalytics] = useState<DailyAnalyticsPoint[]>([]);
  const [logoError, setLogoError] = useState(false);
  // Computed once on mount (not during server render) so the greeting
  // reflects the visitor's own clock, not the server's.
  const [greeting, setGreeting] = useState('Welcome back');
  useEffect(() => {
    setGreeting(greetingForHour(new Date().getHours()));
  }, []);

  useEffect(() => {
    setLogoError(false);
  }, [studio.logoUrl]);

  // Fetch analytics for the selected date range (see DashboardDateRangeFilter).
  useEffect(() => {
    async function loadAnalytics() {
      setLoadingAnalytics(true);
      try {
        const base = studio.id === 'global' ? '/api/v1/admin/analytics' : `/api/v1/studios/${studio.id}/analytics`;
        const qs = `startDate=${dateRange.from}&endDate=${dateRange.to}`;
        const [data, dailyRes] = await Promise.all([
          api<AnalyticsSummary>(`${base}?${qs}`),
          api<{ points: DailyAnalyticsPoint[] }>(`${base}/daily?${qs}`),
        ]);
        setAnalytics(data);
        setDailyAnalytics(dailyRes.points);
      } catch (err) {
        console.error('Failed to load analytics', err);
      } finally {
        setLoadingAnalytics(false);
      }
    }
    loadAnalytics();
  }, [dateRange, studio.id]);

  const totalLeads = initialStats.total;
  const newLeads = initialStats.byStatus.new ?? 0;
  const trialBookedLeads = initialStats.byStatus.trial_booked ?? 0;
  const memberLeads = initialStats.byStatus.member ?? 0;
  const conversionHealth = formatConversionHealth(totalLeads, trialBookedLeads + memberLeads);

  return (
    <div className="space-y-5 pb-12 sm:space-y-8">
      {/* Studio header — no card: no border, no background tint, just the
          content sitting directly on the page. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-5">
          <div className="relative">
            <div
              className="grid h-[68px] w-[68px] shrink-0 place-items-center overflow-hidden rounded-[22px] text-xl font-black text-white shadow-lg"
              style={{ background: studio.brandColor }}
            >
              {studio.logoUrl && !logoError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={studio.logoUrl} alt="" className="h-full w-full object-cover" onError={() => setLogoError(true)} />
              ) : (
                <span className="text-white drop-shadow">{brandInitials(studio.name)}</span>
              )}
            </div>
            {studio.active && (
              <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-white dark:ring-neutral-900">
                <span className="h-2 w-2 animate-ping rounded-full bg-emerald-300 opacity-75" />
              </span>
            )}
            {/* A loose, hand-drawn ring around the avatar — sketchy on
                purpose, not a precise circle, echoing the squiggle doodles
                elsewhere in this header instead of a clean geometric ring. */}
            <svg
              width="84"
              height="84"
              viewBox="0 0 84 84"
              fill="none"
              className="pointer-events-none absolute -left-2 -top-2 hidden sm:block"
              aria-hidden
            >
              <path
                d="M42 4C64 3 80 18 80 41C80 63 65 80 42 80C20 80 4 64 5 41C6 19 21 5 42 4Z"
                stroke={studio.brandColor}
                strokeWidth="1.5"
                opacity="0.35"
              />
            </svg>
          </div>

          <div>
            <p className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">
              {greeting}, <span className="font-black text-zinc-900 dark:text-white">{adminName}</span> 👋
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-black tracking-tight text-zinc-900 dark:text-white">
                {studio.name}
              </h1>
              <Badge
                tone={studio.active ? 'success' : 'neutral'}
                className="rounded-xl px-3 py-1 text-[10px] font-black uppercase tracking-widest"
              >
                {studio.active ? 'Active' : 'Inactive'}
              </Badge>
            </div>
            {/* A small hand-drawn underline doodle beneath the studio
                name — a sketchy accent, not a precise geometric one. */}
            <svg width="92" height="10" viewBox="0 0 92 10" fill="none" className="mt-0.5 -mb-0.5" aria-hidden>
              <path
                d="M2 6.5Q18 2 34 6T66 5.5T90 7"
                stroke={studio.brandColor}
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.7"
              />
            </svg>
            <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">
              Grow your studio, members and revenue — all in one place.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span
                className="flex items-center gap-1 rounded-full px-3 py-1 font-mono text-[10px] font-bold tracking-tight"
                style={{ background: `${studio.brandColor}18`, color: studio.brandColor, border: `1px solid ${studio.brandColor}30` }}
              >
                /{studio.slug}
              </span>
              <span
                className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-bold"
                style={{ background: `${studio.brandColor}18`, color: studio.brandColor, border: `1px solid ${studio.brandColor}30` }}
              >
                <Clock className="h-3 w-3" />
                Since {new Date(studio.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
              </span>
            </div>
          </div>
        </div>

        {studio.id !== 'global' && (
          <div className="relative flex items-center gap-3">
            {/* A hand-drawn sparkle doodle, like a little "try this" scribble
                next to the primary action — matching the sketch-style
                underline below the studio name instead of being the only
                doodle accent on the page. */}
            <svg
              width="26"
              height="26"
              viewBox="0 0 26 26"
              fill="none"
              className="absolute -right-2 -top-5 hidden sm:block"
              aria-hidden
            >
              <path
                d="M13 2C13.5 7 14 11 20 12.5C14 13.5 13.5 18 13 23C12.3 18 11.8 13.6 6 12.5C11.8 11.4 12.3 7 13 2Z"
                fill={studio.brandColor}
                opacity="0.55"
              />
            </svg>
            <Link href={`/admin/studios/${studio.id}/campaigns/new`}>
              <Button
                leftIcon={<Plus className="h-4 w-4" />}
                suppressHydrationWarning
                className="shadow-lg"
                style={{ boxShadow: `0 4px 14px ${studio.brandColor}40` } as React.CSSProperties}
              >
                New Campaign
              </Button>
            </Link>
          </div>
        )}
      </div>

      {/* Overview — stat cards, pipeline funnel, lead distribution, recent
          activity — followed directly by Detailed Analytics below, all on
          one page now instead of split across two tabs (see the removed
          Tabs Selector this replaced). */}
      <>
          {/* Business Overview — exactly the 6 tiles in the reference
              (Total Leads, New Leads, Trial Bookings, Active Members,
              Conversion Rate, Follow-ups Due), each with a real
              period-over-period trend badge from LeadStats.trend where the
              reference shows one. Campaigns/Escalations/WhatsApp-usage
              tiles that used to be here are gone — not in the reference. */}
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-black uppercase tracking-[0.18em] text-zinc-400">Business Overview</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              label="Total Leads"
              value={totalLeads}
              icon={<Users className="h-5 w-5" />}
              href={`/admin/studios/${studio.id}/leads`}
              hint="All leads captured in this studio"
              color="violet"
              trend={toCardTrend(initialStats.trend?.totalLeads)}
            />
            <StatCard
              label="New Leads"
              value={newLeads}
              icon={<Megaphone className="h-5 w-5" />}
              href={`/admin/studios/${studio.id}/leads?statuses=new`}
              hint="Leads added in the selected period"
              color="violet"
              trend={toCardTrend(initialStats.trend?.newLeads)}
            />
            <StatCard
              label="Trial Bookings"
              value={trialBookedLeads}
              icon={<Star className="h-5 w-5" />}
              href={`/admin/studios/${studio.id}/leads?statuses=trial_booked`}
              hint="Trial classes booked by leads"
              color="amber"
              trend={toCardTrend(initialStats.trend?.trialBookings)}
            />
            <StatCard
              label="Active Members"
              value={memberLeads}
              icon={<Users className="h-5 w-5" />}
              href={`/admin/studios/${studio.id}/leads?statuses=member`}
              hint="Leads converted to paying members"
              color="emerald"
              trend={toCardTrend(initialStats.trend?.activeMembers)}
            />
            <StatCard
              label="Conversion Rate"
              value={conversionHealth}
              icon={<Activity className="h-5 w-5" />}
              hint="Trial to member conversion rate"
              color="violet"
            />
            <StatCard
              label="Follow-ups Due"
              value={analytics?.followupsRequired ?? '—'}
              icon={<AlertTriangle className="h-5 w-5" />}
              href={`/admin/studios/${studio.id}/leads?statuses=new,contacted&maxAttempts=3`}
              hint="Leads needing a follow-up action"
              color="violet"
            />
          </div>

          {/* Pipeline Overview (FunnelStrip) removed per request — Lead
              Distribution takes that larger slot instead, with Operations
              Summary moved up next to it (it used to be a standalone card
              further down, under Performance Trends). */}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4 sm:p-6">
              <StatusDonut
                byStatus={initialStats.byStatus}
                total={initialStats.total}
              />
            </div>
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4 sm:p-6">
              <div className="mb-4 flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-zinc-400" />
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-400">Operations Summary</h3>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-white/10">
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 text-sm font-semibold text-zinc-600 dark:text-zinc-300">
                    <Phone className="h-4 w-4 text-violet-500" /> Follow-ups Due
                  </span>
                  <span className="text-lg font-black text-zinc-900 dark:text-white">{analytics?.followupsRequired ?? '—'}</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 text-sm font-semibold text-zinc-600 dark:text-zinc-300">
                    <Clock className="h-4 w-4 text-rose-500" /> Reminders Due
                  </span>
                  <span className="text-lg font-black text-zinc-900 dark:text-white">{remindersDueCount}</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 text-sm font-semibold text-zinc-600 dark:text-zinc-300">
                    <MessageCircle className="h-4 w-4 text-sky-500" /> Unanswered Conversations
                  </span>
                  <span className="text-lg font-black text-zinc-900 dark:text-white">{analytics?.unrespondedMessages ?? '—'}</span>
                </div>
              </div>
            </div>
          </div>

        </>

      <div className="space-y-6 border-t border-zinc-200 pt-6 dark:border-zinc-800">
          {/* No visible date-range picker here — not in the reference
              layout. `duration` stays at its initial 30-day default (see
              useState above); the fetch effect still re-runs if that ever
              changes from code, just nothing in this UI changes it anymore. */}
          {analytics ? (
            <>
              {/* Compact "mission control" widgets, matching the
                  reference dashboard layout — replacing the previous
                  sprawling metrics grid + campaigns table + ROI
                  calculator, which was a lot more than the reference
                  asked for. */}
              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-zinc-400" />
                    <div>
                      <h3 className="text-sm font-black uppercase tracking-[0.15em] text-zinc-900 dark:text-white">
                        Performance Trends
                      </h3>
                      <p className="text-[11px] font-semibold text-zinc-400">
                        Daily connections and conversions — filterable by date range
                      </p>
                    </div>
                  </div>
                  <DashboardDateRangeFilter value={dateRange} onChange={setDateRange} />
                </div>
                {dailyAnalytics.length === 0 || dailyAnalytics.every((d) => d.outboundMessagesSent === 0 && d.connectedLeads === 0 && d.convertedLeads === 0) ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                    <Activity className="h-6 w-6 text-zinc-300 dark:text-zinc-700" />
                    <p className="text-xs font-semibold text-zinc-400">No activity in this period.</p>
                  </div>
                ) : (
                  // Real Highcharts 3D column chart (highcharts-3d module),
                  // same technique as InfAIra Twin's reference widget — see
                  // components/widgets/PerformanceTrendsChart.tsx. Reference
                  // shows a 3rd "Trial Bookings" series — there's no real
                  // per-day trial-booking count fetched anywhere yet
                  // (DailyAnalyticsPoint only has connectedLeads/
                  // convertedLeads/outboundMessagesSent), so it's left out
                  // rather than faked.
                  <PerformanceTrendsChart data={dailyAnalytics} />
                )}
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-zinc-400">
              No analytics data compiled for this studio.
            </div>
          )}
        </div>
    </div>
  );
}
