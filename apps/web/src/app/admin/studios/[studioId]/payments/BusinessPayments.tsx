'use client';

// A business's Payments: what its customers pay it through its own Stripe account (spec 24, built on the platform page of spec 04).
// Reads and writes all go through `api()` in the browser, so the demo's in-memory state (lib/mock/businessPayments.ts) stays on one side.
// State in the URL: ?tab=invoices|subscriptions &range= (or from/to) &status= &q= &page=.

import { Download, Unlink } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditGatewaySheet } from '@/app/admin/payments/EditGatewaySheet';
import { GatewayCard, type GatewayState } from '@/app/admin/payments/GatewayCard';
import type { LedgerState } from '@/app/admin/payments/InvoiceLedger';
import { RangePicker, topPill } from '@/app/admin/payments/RangePicker';
import { isConnected, parseRange, parseStatus, rangeToUnix, type Gateway, type Invoice, type PayRange } from '@/app/admin/payments/lib';
import { HeaderActions } from '@/components/HeaderActions';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { NoAccess } from '@/components/ui/NoAccess';
import { Tabs } from '@/components/ui/Tabs';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { Campaign, MemberSubscription } from '@/lib/types';
import { AREA, GRID } from './gridLayout';
import { Ledger } from './Ledger';
import {
  BUSINESS_PRESETS, NO_STATS, PAGE_SIZE, filterInvoices, invoicesToCsv, lastPage, parsePage, parseTab, rangePatch, sortNewest, statsCurrency, statusCounts, summarize, webhookUrl,
  type History, type Stats,
} from './logic';
import { PaymentLinkCard, type CampaignsState } from './PaymentLinkCard';
import { Subscriptions, type HistoryState, type SubsState } from './Subscriptions';
import { Summary } from './Summary';

// Module cache: coming back to the page shows the last data at once, then refreshes it quietly.
interface Cached { gateway?: Gateway; history: Record<string, History>; subs?: MemberSubscription[]; campaigns?: Campaign[] }
const cache: Record<string, Cached> = {};
const entry = (studioId: string) => (cache[studioId] ??= { history: {} });
const hKey = (r: PayRange) => `${r.key}:${r.from}:${r.to}`;
const ALL: PayRange = { key: 'all', from: '', to: '', label: 'All time' };
const NOT_CONNECTED: Gateway = { stripeAccountId: '', stripePublishableKey: '', hasStripeSecretKey: false, hasStripeWebhookSecret: false };
const msg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const sameGateway = (a: Gateway, b: Gateway) => JSON.stringify(a) === JSON.stringify(b);

/** Put a filter in the address without asking the server for the page again. State must be null: Next only syncs useSearchParams for those calls. */
function setParams(patch: Record<string, string | null>, keepPage = false) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(patch)) { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); }
  if (!keepPage) url.searchParams.delete('page');
  window.history.replaceState(null, '', url);
}

export default function BusinessPayments({ studioId, studioSlug, businessName, currency, canDisconnect }: {
  studioId: string; studioSlug?: string; businessName?: string;
  /** The business currency (Studio.currency), when the API gives one. */
  currency?: string;
  /** Business admins and super admins only; staff never see Disconnect. */
  canDisconnect: boolean;
}) {
  const sp = useSearchParams();
  const tab = parseTab(sp.get('tab'));
  const range = useMemo(() => parseRange(new URLSearchParams(sp.toString()), new Date(), BUSINESS_PRESETS), [sp]);
  const rangeKey = hKey(range);
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const status = parseStatus(sp.get('status'));
  const q = (sp.get('q') ?? '').trim();
  const page = parsePage(sp.get('page'));
  const c = entry(studioId);

  const [gw, setGw] = useState<GatewayState | { status: 'forbidden' }>(c.gateway ? { status: 'ready', gateway: c.gateway } : { status: 'loading' });
  const [hist, setHist] = useState<History | null>(c.history[rangeKey] ?? null);
  const [histError, setHistError] = useState(false);
  const [allHist, setAllHist] = useState<HistoryState>({ status: 'idle' });
  const [subs, setSubs] = useState<SubsState>(c.subs ? { status: 'ready', rows: c.subs } : { status: 'loading' });
  const [camps, setCamps] = useState<CampaignsState>(c.campaigns ? { status: 'ready', campaigns: c.campaigns } : { status: 'loading' });
  const [sheet, setSheet] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [text, setText] = useState(q);
  const [origin, setOrigin] = useState('');

  const gateway = gw.status === 'ready' ? gw.gateway : null;
  const connected = !!gateway && isConnected(gateway);

  useEffect(() => setOrigin(window.location.origin), []);

  // ───────── Loading ─────────
  const loadGateway = useCallback(async () => {
    const cc = entry(studioId);
    if (!cc.gateway) setGw({ status: 'loading' });
    try {
      const res = await api<Gateway>(`/api/v1/me/studios/${studioId}/payments`);
      const next = cc.gateway && sameGateway(cc.gateway, res) ? cc.gateway : res; // same data, same object: an open sheet is never reset
      cc.gateway = next;
      setGw((cur) => (cur.status === 'ready' && cur.gateway === next ? cur : { status: 'ready', gateway: next }));
    } catch (e) {
      if ((e as { status?: number }).status === 403) setGw({ status: 'forbidden' });
      else if (!cc.gateway) setGw({ status: 'error' }); // a failed quiet refresh keeps what is on screen
    }
  }, [studioId]);
  useEffect(() => { void loadGateway(); }, [loadGateway]);

  const fetchHistory = useCallback(async (r: PayRange): Promise<History> => {
    const { startDate, endDate } = rangeToUnix(r);
    const p = new URLSearchParams();
    if (startDate) p.set('startDate', String(startDate));
    if (endDate) p.set('endDate', String(endDate));
    const res = await api<{ invoices?: Invoice[] | null; stats?: Stats }>(`/api/v1/me/studios/${studioId}/billing/history${p.size ? `?${p}` : ''}`);
    const h = { invoices: sortNewest(res.invoices ?? []), stats: res.stats ?? NO_STATS };
    entry(studioId).history[hKey(r)] = h;
    return h;
  }, [studioId]);

  const loadHistory = useCallback(async () => {
    const r = rangeRef.current, key = hKey(r);
    const cached = entry(studioId).history[key];
    setHist(cached ?? null);
    setHistError(false);
    try {
      const h = await fetchHistory(r);
      if (hKey(rangeRef.current) === key) setHist(h);
    } catch {
      if (!cached && hKey(rangeRef.current) === key) setHistError(true);
    }
  }, [studioId, fetchHistory]);
  useEffect(() => { if (connected) void loadHistory(); }, [connected, rangeKey, loadHistory]);

  // A subscription's payment history: the whole billing history (no date range), matched on the lead. Loaded when a row is opened.
  const loadAllHistory = useCallback(async () => {
    const cached = entry(studioId).history[hKey(ALL)];
    setAllHist(cached ? { status: 'ready', invoices: cached.invoices } : { status: 'loading' });
    try { setAllHist({ status: 'ready', invoices: (await fetchHistory(ALL)).invoices }); } catch { if (!cached) setAllHist({ status: 'error' }); }
  }, [studioId, fetchHistory]);

  const loadSubs = useCallback(async () => {
    const cc = entry(studioId);
    if (!cc.subs) setSubs({ status: 'loading' });
    try {
      const res = await api<{ subscriptions?: MemberSubscription[] | null }>(`/api/v1/me/studios/${studioId}/member-subscriptions`);
      cc.subs = res.subscriptions ?? [];
      setSubs({ status: 'ready', rows: cc.subs });
    } catch (e) {
      if (!cc.subs) setSubs({ status: 'error', message: msg(e, 'The request failed.') });
    }
  }, [studioId]);
  useEffect(() => { if (tab === 'subscriptions') void loadSubs(); }, [tab, loadSubs]);

  const loadCampaigns = useCallback(async () => {
    const cc = entry(studioId);
    if (!cc.campaigns) setCamps({ status: 'loading' });
    try {
      const res = await api<{ campaigns?: Campaign[] | null }>(`/api/v1/studios/${studioId}/campaigns`);
      cc.campaigns = res.campaigns ?? [];
      setCamps({ status: 'ready', campaigns: cc.campaigns });
    } catch { if (!cc.campaigns) setCamps({ status: 'error' }); }
  }, [studioId]);
  useEffect(() => { void loadCampaigns(); }, [loadCampaigns]);

  // The search box writes ?q= 250ms after typing stops.
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== (new URL(window.location.href).searchParams.get('q') ?? '')) setParams({ q: text.trim() || null }); }, 250);
    return () => clearTimeout(t);
  }, [text]);

  // ───────── Derived ─────────
  const invoices = useMemo(() => hist?.invoices ?? [], [hist]);
  const counts = useMemo(() => statusCounts(invoices, q), [invoices, q]);
  const filtered = useMemo(() => filterInvoices(invoices, status, q), [invoices, status, q]);
  const cur = statsCurrency(currency, invoices);
  const sums = useMemo(() => summarize(invoices, hist?.stats, range.key === 'all', cur), [invoices, hist, range.key, cur]);
  const subsTotal = subs.status === 'ready' ? subs.rows.length : 0;

  const ledgerState: LedgerState = gw.status === 'loading' ? 'loading' : gw.status === 'error' || histError ? 'error' : !connected ? 'not-connected' : !hist ? 'loading' : 'ready';
  const total = tab === 'invoices' ? filtered.length : subsTotal;
  const ready = tab === 'invoices' ? ledgerState === 'ready' : subs.status === 'ready';
  const curPage = Math.min(page, lastPage(total));
  // An out-of-range ?page= goes to the last page there is.
  useEffect(() => { if (ready && page > lastPage(total)) setParams({ page: lastPage(total) > 1 ? String(lastPage(total)) : null }, true); }, [ready, page, total]);

  // ───────── Actions ─────────
  function clearFilters() { setText(''); setParams({ status: null, q: null, range: null, from: null, to: null }); }

  function exportCsv() {
    const blob = new Blob(['﻿', invoicesToCsv(filtered)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `invoices-${studioSlug || studioId}-${range.key === 'custom' ? `${range.from}_${range.to}` : range.key}${status === 'all' ? '' : `-${status}`}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function disconnect() {
    const ok = await confirmDialog({
      title: 'Disconnect Stripe?', message: 'New payments and subscription renewals will stop until you connect again.',
      confirmLabel: 'Disconnect', tone: 'danger', destructive: true, icon: Unlink,
    });
    if (!ok) return;
    setDisconnecting(true);
    try {
      await api(`/api/v1/me/studios/${studioId}/payments/stripe`, { method: 'POST', json: { stripeAccountId: '', stripePublishableKey: '', stripeSecretKey: '', stripeWebhookSecret: '' } });
      const cc = entry(studioId);
      cc.gateway = NOT_CONNECTED; cc.history = {};
      setGw({ status: 'ready', gateway: NOT_CONNECTED }); setHist(null); setAllHist({ status: 'idle' });
      toast('Stripe disconnected');
    } catch (e) {
      toast(msg(e, 'Couldn’t disconnect Stripe'), 'error');
    } finally { setDisconnecting(false); }
  }

  if (gw.status === 'forbidden') return <NoAccess section="Payments" homeHref="/admin" />;
  const webhook = origin ? webhookUrl(origin, studioId) : '';

  return (
    <div className="space-y-5 pb-4">
      <p className="px-2 pt-5 text-[14px] leading-5 text-site-ink/70">Payments your customers make to {businessName || 'your business'}, through your own Stripe account.</p>
      <Tabs
        label="Payments sections" value={tab} onChange={(k) => setParams({ tab: k === 'invoices' ? null : k })}
        items={[{ key: 'invoices', label: 'Invoices' }, { key: 'subscriptions', label: 'Subscriptions', title: 'Customers on a repeating payment plan' }]}
      />

      {tab === 'invoices' ? (
        <>
          <HeaderActions>
            <RangePicker range={range} presets={BUSINESS_PRESETS} onChange={(r) => setParams(rangePatch(r))} />
            <Button variant="secondary" onClick={exportCsv} disabled={filtered.length === 0} className={topPill} aria-label="Export CSV" leftIcon={<Download className="h-4 w-4 shrink-0" />}>
              <span className="hidden sm:inline">Export CSV</span>
            </Button>
          </HeaderActions>

          <div className={GRID}>
            <div className={AREA.summary}><Summary sums={sums} currency={cur} state={ledgerState === 'loading' ? 'loading' : ledgerState === 'error' ? 'unavailable' : 'ready'} /></div>
            <div className={AREA.gateway}>
              <GatewayCard
                state={gw} onEdit={() => setSheet(true)} onRetry={() => void loadGateway()}
                title="Stripe gateway" intro="Connect your business’s Stripe account to take payments from your customers."
                statusLine="Connected · payments go to your Stripe account" webhookUrl={webhook} webhookChip="Webhook secret"
                onDisconnect={canDisconnect ? () => void disconnect() : undefined} disconnecting={disconnecting}
              />
            </div>
            <div className={AREA.ledger}>
              <Ledger
                studioId={studioId} state={ledgerState} counts={counts} status={status} onStatus={(s) => setParams({ status: s === 'all' ? null : s })}
                text={text} onText={setText} rows={filtered.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE)} total={filtered.length} page={curPage}
                noneAtAll={invoices.length === 0 && range.key === 'all'} onClear={clearFilters}
                onRetry={() => { void loadGateway(); if (connected) void loadHistory(); }}
              />
            </div>
            <div className={AREA.link}><PaymentLinkCard studioId={studioId} studioSlug={studioSlug} state={camps} onRetry={() => void loadCampaigns()} /></div>
          </div>
        </>
      ) : (
        <Subscriptions
          studioId={studioId} state={subs} page={curPage} history={connected ? allHist : { status: 'off' }}
          onOpen={() => { if (connected) void loadAllHistory(); }} onRetry={() => void loadSubs()} onRetryHistory={() => void loadAllHistory()}
        />
      )}

      <EditGatewaySheet
        open={sheet} gateway={gateway} onClose={() => setSheet(false)} onSaved={() => void loadGateway()}
        studioId={studioId} label="Stripe credentials" confirmDiscard webhookUrl={webhook}
        intro="These keys connect your business’s own Stripe account, so customer payments go straight to you. Find them in your Stripe dashboard under Developers."
        submitLabel={connected ? 'Save credentials' : 'Connect Stripe'} toastFor={(first) => (first ? 'Stripe connected' : 'Credentials saved')}
      />
    </div>
  );
}
