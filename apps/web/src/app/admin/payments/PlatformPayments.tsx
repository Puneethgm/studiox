'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { HeaderActions } from '@/components/HeaderActions';
import { Button } from '@/components/ui/Button';
import { CountUp } from '@/components/site/CountUp';
import { api } from '@/lib/api';
import type { Studio } from '@/lib/types';
import { EditGatewaySheet } from './EditGatewaySheet';
import { GatewayCard, type GatewayState } from './GatewayCard';
import { InvoiceLedger, LEDGER_PAGE, type LedgerState } from './InvoiceLedger';
import { PlansHealth } from './PlansHealth';
import { RangePicker, topPill } from './RangePicker';
import {
  PLATFORM_CURRENCY, estMonthly, invoicesToCsv, isConnected, money, pageQuery, parseRange, parseStatus, pricesFromPlans, rangeToUnix, tierCounts,
  FALLBACK_PRICES, type Gateway, type Invoice, type PayRange, type StatusTab,
} from './lib';
import { PRODUCT } from '@/config/InfAIraSocial';

interface Stats { outstandingSGD: number; lifetimePaidSGD: number; lifetimePaidTotal?: number }
type History = { invoices: Invoice[]; stats: Stats };

// Module cache: coming back to the page renders instantly, then refreshes quietly.
const cache: { gateway?: Gateway; studios?: Studio[]; prices?: Record<string, number>; history: Record<string, History> } = { history: {} };
const historyKey = (r: PayRange) => `${r.key}:${r.from}:${r.to}`;

const panel = 'site-shadow-block rounded-[24px] bg-white';

export default function PlatformPayments() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const range = useMemo(() => parseRange(new URLSearchParams(sp.toString())), [sp]);
  const status = parseStatus(sp.get('status'));

  const [gw, setGw] = useState<GatewayState>(cache.gateway ? { status: 'ready', gateway: cache.gateway } : { status: 'loading' });
  const [studios, setStudios] = useState<Studio[] | null>(cache.studios ?? null);
  const [prices, setPrices] = useState<Record<string, number>>(cache.prices ?? FALLBACK_PRICES);
  const [hist, setHist] = useState<History | null>(cache.history[historyKey(range)] ?? null);
  const [histError, setHistError] = useState(false);
  const [visible, setVisible] = useState(LEDGER_PAGE);
  const [sheet, setSheet] = useState(false);

  const gateway = gw.status === 'ready' ? gw.gateway : null;
  const connected = !!gateway && isConnected(gateway);

  const go = useCallback((r: PayRange, s: StatusTab) => router.replace(`${pathname}${pageQuery(r, s)}`, { scroll: false }), [router, pathname]);

  const loadGateway = useCallback(async () => {
    if (!cache.gateway) setGw({ status: 'loading' });
    try {
      const res = await api<Gateway>('/api/v1/me/studios/global/payments');
      cache.gateway = res;
      setGw({ status: 'ready', gateway: res });
    } catch {
      if (!cache.gateway) setGw({ status: 'error' }); // a failed quiet refresh keeps what is on screen
    }
  }, []);

  useEffect(() => { void loadGateway(); }, [loadGateway]);

  useEffect(() => {
    api<{ studios: Studio[] }>('/api/v1/admin/studios').then((r) => { cache.studios = r.studios ?? []; setStudios(cache.studios); }).catch(() => setStudios((s) => s ?? []));
    fetch('/api/v1/public/platform/plans').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => { cache.prices = pricesFromPlans(d); setPrices(cache.prices); });
  }, []);

  const loadHistory = useCallback(async (r: PayRange, quiet: boolean) => {
    const key = historyKey(r);
    if (!quiet) setHist(null);
    setHistError(false);
    try {
      const { startDate, endDate } = rangeToUnix(r);
      const q = new URLSearchParams();
      if (startDate) q.set('startDate', String(startDate));
      if (endDate) q.set('endDate', String(endDate));
      const res = await api<{ invoices: Invoice[] | null; stats?: Stats }>(`/api/v1/me/studios/global/billing/history${q.size ? `?${q}` : ''}`);
      const h = { invoices: res.invoices ?? [], stats: res.stats ?? { outstandingSGD: 0, lifetimePaidSGD: 0 } };
      cache.history[key] = h;
      setHist((cur) => (historyKey(parseRange(new URLSearchParams(window.location.search))) === key ? h : cur));
    } catch {
      if (!cache.history[key]) setHistError(true);
    }
  }, []);

  useEffect(() => {
    if (!connected) return;
    const cached = cache.history[historyKey(range)];
    setHist(cached ?? null);
    void loadHistory(range, !!cached);
    setVisible(LEDGER_PAGE);
  }, [connected, range, loadHistory]);
  useEffect(() => setVisible(LEDGER_PAGE), [status]);

  // ───────── derived numbers ─────────
  const invoices = hist?.invoices ?? [];
  const counts = useMemo(() => {
    const c: Record<StatusTab, number> = { all: invoices.length, paid: 0, open: 0, void: 0, uncollectible: 0 };
    for (const i of invoices) if (i.status in c) c[i.status as StatusTab] += 1;
    return c;
  }, [invoices]);
  const filteredInvoices = useMemo(() => (status === 'all' ? invoices : invoices.filter((i) => i.status === status)), [invoices, status]);

  const collectedCents = range.key === 'all' && hist
    ? (hist.stats.lifetimePaidTotal ?? hist.stats.lifetimePaidSGD)
    : invoices.filter((i) => i.status === 'paid' && i.currency.toUpperCase() === PLATFORM_CURRENCY).reduce((n, i) => n + i.amount_paid, 0);
  const outstandingCents = hist?.stats.outstandingSGD ?? 0;
  const monthlyCents = studios ? estMonthly(studios, prices) : 0;
  const pastDue = (studios ?? []).filter((s) => s.subscriptionTier === 'past_due');
  const tiers = studios ? tierCounts(studios) : {};

  const summaryLoading = gw.status === 'loading' || (connected && !hist && !histError);
  const ledgerState: LedgerState = gw.status === 'loading' ? 'loading' : gw.status === 'error' || histError ? 'error' : !connected ? 'not-connected' : !hist ? 'loading' : 'ready';

  function exportCsv() {
    const blob = new Blob([invoicesToCsv(filteredInvoices, studios ?? [])], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${PRODUCT.slug}-invoices-${range.key === 'custom' ? `${range.from}_${range.to}` : range.key}${status === 'all' ? '' : `-${status}`}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 pb-2 xl:grid-cols-[minmax(0,1fr)_380px] xl:grid-rows-[auto_1fr]">
      <HeaderActions>
        <RangePicker range={range} onChange={(r) => go(r, status)} />
        <Button variant="secondary" onClick={exportCsv} disabled={filteredInvoices.length === 0} className={topPill} aria-label="Export CSV" leftIcon={<Download className="h-4 w-4 shrink-0" />}>
          <span className="hidden sm:inline">Export CSV</span>
        </Button>
      </HeaderActions>

      {/* Summary */}
      <section aria-label="Summary" className={`${panel} p-5 sm:p-6 xl:col-start-1 xl:row-start-1 xl:self-start`}>
        {summaryLoading ? (
          <div className="animate-pulse" aria-busy="true">
            <div className="h-9 w-3/4 rounded-lg bg-site-ink/[0.06]" /><div className="mt-3 h-4 w-1/2 rounded bg-site-ink/[0.05]" />
            <div className="mt-7 grid grid-cols-2 gap-6 sm:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[88px] rounded-lg bg-site-ink/[0.05]" />)}</div>
          </div>
        ) : (
          <>
            <h2 className="font-display text-[28px] font-normal leading-[1.15] tracking-[-0.02em] text-site-ink2 sm:text-[30px] min-[1440px]:text-[36px]">
              {money(collectedCents, PLATFORM_CURRENCY, true)} collected.{' '}
              {outstandingCents > 0 ? <>{money(outstandingCents, PLATFORM_CURRENCY, true)} still <em className="italic text-site-pulse">owed.</em></> : <>Nothing <em className="italic text-site-pulse">owed.</em></>}
            </h2>
            <p className="mt-1.5 text-[15px] text-site-ink/60">Subscriptions businesses pay to {PRODUCT.name} · {range.label}</p>
            <dl className="mt-6 grid grid-cols-2 gap-y-6 sm:grid-cols-[1fr_1.25fr_1fr_1fr]">
              <Stat label="Collected" value={money(collectedCents, PLATFORM_CURRENCY, true)} caption={`${counts.paid} paid invoices`} first />
              <Stat label="Outstanding" value={money(outstandingCents, PLATFORM_CURRENCY, true)} caption={<><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-site-yellow align-baseline ring-1 ring-black/10" />{counts.open} open · {counts.uncollectible} uncollectible</>} />
              <Stat label="Est. monthly" value={money(monthlyCents, PLATFORM_CURRENCY, true)} caption="Estimated from plans" />
              <Stat label="Past due" value={String(pastDue.length)} caption={pastDue.length === 0 ? <span>All plans current</span> : (
                <span className="flex min-w-0 items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full bg-site-ink/25" />
                  <Link href={`/admin/studios/${pastDue[0]!.id}`} className="truncate underline underline-offset-2" title={pastDue[0]!.name}>{pastDue[0]!.name}</Link>{pastDue.length > 1 && <span className="shrink-0">+{pastDue.length - 1} more</span>}
                </span>)} />
            </dl>
          </>
        )}
      </section>

      {/* Right column: gateway, plans */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-2 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:grid-cols-1 xl:content-start">
        <GatewayCard state={gw} onEdit={() => setSheet(true)} onRetry={() => void loadGateway()} />
        <PlansHealth studios={studios} counts={tiers} loading={studios === null} />
      </div>

      <div className="xl:col-start-1 xl:row-start-2 xl:self-start">
        <InvoiceLedger
          state={ledgerState} invoices={filteredInvoices} counts={counts} status={status} onStatus={(s) => go(range, s)} studios={studios ?? []}
          visible={visible} onMore={() => setVisible((v) => v + LEDGER_PAGE)} filtered={range.key !== 'all'} onRetry={() => { void loadGateway(); if (connected) void loadHistory(range, false); }}
        />
      </div>

      <EditGatewaySheet open={sheet} gateway={gateway} onClose={() => setSheet(false)} onSaved={() => void loadGateway()} />
    </div>
  );
}

function Stat({ label, value, caption, first }: { label: string; value: string; caption: React.ReactNode; first?: boolean }) {
  return (
    <div className={`min-w-0 px-0 sm:px-4 ${first ? 'sm:pl-0' : 'sm:border-l sm:border-site-ink/[0.09]'}`}>
      <dt className="text-[14px] text-site-ink/60">{label}</dt>
      <dd className="mt-1.5 font-sans text-[26px] min-[1440px]:text-[30px] font-semibold leading-none tracking-[-0.02em] text-site-ink2"><CountUp value={value} /></dd>
      <dd className="mt-2 text-[13px] leading-[18px] text-site-ink/60">{caption}</dd>
    </div>
  );
}
