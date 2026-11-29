'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ChevronDown, Copy, Users } from 'lucide-react';
import { STATUS_LABEL, STATUS_TONE } from '@/app/admin/payments/InvoiceLedger';
import type { Invoice } from '@/app/admin/payments/lib';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { Pagination } from '@/components/ui/Pagination';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/datetime';
import type { MemberSubscription } from '@/lib/types';
import { Receipts } from './Ledger';
import { PAGE_SIZE, cadence, formatMoney, invoiceAmount, leadHref, leadInvoices, nextChargeKind, subStatus } from './logic';

export type SubsState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; rows: MemberSubscription[] };
/** Every invoice the billing history holds (no date range), for the payment history inside an open row. */
export type HistoryState = { status: 'idle' } | { status: 'off' } | { status: 'loading' } | { status: 'error' } | { status: 'ready'; invoices: Invoice[] };

// Same columns in the header and every row. 1280px+: all seven. 1024–1279px: no "Repeats" (it is in the open row). Below 1024px: stacked items.
const COLS = 'lg:max-xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_96px_104px_132px_40px] xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_104px_120px_104px_150px_40px]';
const HEAD = 'hidden gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid';

/** Customers on a repeating payment plan: one row each; open a row for the Stripe ids and that customer's payment history. */
export function Subscriptions({ studioId, state, page, history, onOpen, onRetry, onRetryHistory }: {
  studioId: string; state: SubsState; page: number; history: HistoryState;
  /** A row was opened: load the payment history if it isn't loaded yet. */
  onOpen: () => void; onRetry: () => void; onRetryHistory: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = state.status === 'ready' ? state.rows : [];
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <Card title="Subscriptions" subtitle="Customers on a repeating payment plan" serifTitle noPadding>
      {state.status === 'loading' && (
        <div className="animate-pulse" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="flex h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0"><div className="h-4 w-44 rounded bg-site-ink/[.07]" /><div className="ml-auto h-[22px] w-20 rounded-full bg-site-ink/[.06]" /></div>)}
        </div>
      )}
      {state.status === 'error' && <ErrorState compact title="Couldn’t load the subscriptions" error={new Error(state.message)} onRetry={onRetry} />}
      {state.status === 'ready' && rows.length === 0 && (
        <EmptyState icon={<SiteIcon icon={Users} className="h-9 w-9 dark:text-zinc-100" />} title="No subscriptions yet." description="Customers who pay on a repeating plan appear here." />
      )}
      {state.status === 'ready' && rows.length > 0 && (
        <>
          <div role="table" aria-label="Subscriptions" aria-rowcount={rows.length + 1}>
            <div role="row" className={cn(HEAD, COLS)}>
              <span role="columnheader">Customer</span><span role="columnheader">Plan</span><span role="columnheader" className="text-right">Amount</span>
              <span role="columnheader" className="hidden xl:block">Repeats</span><span role="columnheader">Status</span><span role="columnheader">Next charge</span><span role="columnheader" className="sr-only">Details</span>
            </div>
            {shown.map((s) => (
              <Row
                key={s.id} sub={s} studioId={studioId} open={openId === s.id} history={history} onRetryHistory={onRetryHistory}
                onToggle={() => { const next = openId === s.id ? null : s.id; setOpenId(next); if (next) onOpen(); }}
              />
            ))}
          </div>
          <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={rows.length} pageSize={PAGE_SIZE} page={page} /></div>
        </>
      )}
    </Card>
  );
}

function Row({ sub: s, studioId, open, onToggle, history, onRetryHistory }: { sub: MemberSubscription; studioId: string; open: boolean; onToggle: () => void; history: HistoryState; onRetryHistory: () => void }) {
  const st = subStatus(s.subscriptionStatus);
  const amount = formatMoney(s.amountPaid, s.currency);
  const kind = nextChargeKind(s);
  const next = kind && s.nextRenewalAt ? (
    <span title={formatDateTime(s.nextRenewalAt)}>{kind === 'retry' ? `Retry ${formatDate(s.nextRenewalAt)}` : formatDate(s.nextRenewalAt)}</span>
  ) : <span className="text-site-ink/45" aria-label="None">—</span>;
  const customer = (
    <Link href={leadHref(studioId, s.leadId)} onClick={(e) => e.stopPropagation()} className="block truncate font-medium hover:underline focus-visible:underline focus-visible:outline-none">{s.leadName || 'Unnamed lead'}</Link>
  );
  const phone = s.leadPhone ? <span className="block truncate text-[13px] leading-4 text-site-ink/60">{s.leadPhone}</span> : null;
  const detailsId = `sub-${s.id}`;
  const toggle = (
    <IconButton label={open ? 'Hide details' : 'Show details'} aria-expanded={open} aria-controls={detailsId} onClick={(e) => { e.stopPropagation(); onToggle(); }}>
      <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
    </IconButton>
  );
  return (
    <div role="row" className="border-b border-[var(--border-default)] text-[15px] text-site-ink2 last:border-b-0">
      {/* The row opens on click; the chevron does the same for keyboards. */}
      <div onClick={onToggle} className="cursor-pointer transition-colors hover:bg-site-ink/[.03]">
        <div className={cn('hidden min-h-[60px] items-center gap-x-4 px-4 py-2 lg:grid', COLS)}>
          <span role="cell" className="min-w-0">{customer}{phone}</span>
          <span role="cell" className="min-w-0 truncate" title={s.planName}>{s.planName}</span>
          <span role="cell" className="text-right tabular-nums">{amount}</span>
          <span role="cell" className="hidden xl:block">{cadence(s.billingInterval, s.billingIntervalCount)}</span>
          <span role="cell"><Badge size="md" tone={st.tone}>{st.label}</Badge></span>
          <span role="cell" className="whitespace-nowrap">{next}</span>
          <span role="cell" className="flex justify-end">{toggle}</span>
        </div>
        <div className="space-y-1.5 px-4 py-3.5 lg:hidden">
          <div className="flex items-start justify-between gap-3">
            <span className="min-w-0 text-[16px]">{customer}{phone}</span>
            {toggle}
          </div>
          <p className="text-[14px] text-site-ink/70">{s.planName} · {amount} · {cadence(s.billingInterval, s.billingIntervalCount).toLowerCase()}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px]"><Badge size="md" tone={st.tone}>{st.label}</Badge>{kind && <span className="text-site-ink/70">{kind === 'retry' ? 'Retry' : 'Next charge'} {formatDate(s.nextRenewalAt!)}</span>}</p>
        </div>
      </div>
      {open && <Details id={detailsId} sub={s} history={history} onRetryHistory={onRetryHistory} />}
    </div>
  );
}

function Details({ id, sub: s, history, onRetryHistory }: { id: string; sub: MemberSubscription; history: HistoryState; onRetryHistory: () => void }) {
  const mine = history.status === 'ready' ? leadInvoices(history.invoices, s.leadId) : null;
  return (
    <div id={id} className="space-y-5 border-t border-[var(--border-default)] bg-site-paper px-4 py-4">
      <dl className="grid gap-4 sm:grid-cols-3">
        <div><dt className="text-[13px] text-site-ink/60">Repeats</dt><dd className="mt-1 text-[15px]">{cadence(s.billingInterval, s.billingIntervalCount)}</dd></div>
        <CopyId label="Stripe subscription ID" value={s.stripeSubscriptionId} />
        <CopyId label="Stripe customer ID" value={s.stripeCustomerId} />
      </dl>
      <div>
        <h3 className="text-[14px] font-medium text-site-ink2">Payment history{mine ? ` (${mine.length})` : ''}</h3>
        {history.status === 'off' && <p className="mt-2 text-[14px] text-site-ink/60">Connect Stripe to see payment history.</p>}
        {(history.status === 'loading' || history.status === 'idle') && <p className="mt-2 text-[14px] text-site-ink/60">Loading payment history…</p>}
        {history.status === 'error' && (
          <p className="mt-2 flex flex-wrap items-center gap-3 text-[14px] text-site-ink/70">Couldn’t load the payment history.<Button size="sm" variant="secondary" onClick={onRetryHistory}>Try again</Button></p>
        )}
        {mine && mine.length === 0 && <p className="mt-2 text-[14px] text-site-ink/60">No payments recorded for this customer yet.</p>}
        {mine && mine.length > 0 && (
          <ul className="mt-2 divide-y divide-[var(--border-default)] rounded-[12px] border border-[var(--border-default)] bg-white">
            {mine.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px]">{i.description || 'Payment'}</p>
                  <p className="text-[13px] text-site-ink/60">{formatDate(i.created * 1000)}</p>
                </div>
                <span className="shrink-0 tabular-nums">{formatMoney(invoiceAmount(i), i.currency)}</span>
                <Badge size="md" tone={STATUS_TONE[i.status] ?? 'neutral'} className="shrink-0">{STATUS_LABEL[i.status] ?? i.status}</Badge>
                <span className="shrink-0"><Receipts inv={i} /></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** A Stripe id with a copy button. */
function CopyId({ label, value }: { label: string; value: string }) {
  async function copy() {
    try { await navigator.clipboard.writeText(value); toast('Copied'); } catch { toast('Couldn’t copy. Select the ID and copy it by hand.', 'error'); }
  }
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-site-ink/60">{label}</dt>
      <dd className="mt-1 flex items-center gap-1">
        {value
          ? <><code className="min-w-0 select-all truncate font-mono text-[13px]">{value}</code><IconButton label={`Copy ${label}`} onClick={() => void copy()}><Copy /></IconButton></>
          : <span className="text-site-ink/45" aria-label="None">—</span>}
      </dd>
    </div>
  );
}
