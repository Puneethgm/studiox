'use client';

import Link from 'next/link';
import { ArrowUpRight, FileText, Search } from 'lucide-react';
import { LedgerEmpty, LedgerHeader, LedgerSkeleton, ReceiptCard, STATUS_LABEL, STATUS_TONE, type LedgerState } from '@/app/admin/payments/InvoiceLedger';
import type { Invoice, StatusTab } from '@/app/admin/payments/lib';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import { Pagination } from '@/components/ui/Pagination';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/datetime';
import { PAGE_SIZE, buyerLeadId, buyerName, formatMoney, invoiceAmount, invoiceRef, isDue, leadHref, safeHref } from './logic';

// The same columns in the header and every row. From 1280px: Ref, Date, Buyer, Amount, Status, Receipt; from 1440px also Description.
// Below 1280px each invoice is a small stacked item (buyer and amount, then ref and date, then the description, then the status and receipt).
const COLS = 'xl:grid-cols-[84px_92px_minmax(0,1fr)_108px_100px_72px] min-[1440px]:grid-cols-[84px_92px_minmax(0,1fr)_minmax(0,1.1fr)_108px_100px_72px]';
const HEAD = 'hidden gap-x-3 border-t border-site-ink/[0.07] py-2.5 text-[14px] text-site-ink/60 xl:grid';
const ROW = 'border-t border-site-ink/[0.07] transition-colors hover:bg-site-ink/[0.03]';

/** The invoice ledger for one business: the 04 receipt card, status tabs with counts, search, 25 invoices a page with the shared Pagination. */
export function Ledger({ studioId, state, counts, status, onStatus, text, onText, rows, total, page, noneAtAll, onClear, onRetry }: {
  studioId: string; state: LedgerState; counts: Record<StatusTab, number>; status: StatusTab; onStatus: (s: StatusTab) => void;
  text: string; onText: (v: string) => void;
  /** This page's invoices, and how many match the filters in all. */
  rows: Invoice[]; total: number; page: number;
  /** Connected, and not one invoice exists (no filter is hiding any). */
  noneAtAll: boolean; onClear: () => void; onRetry: () => void;
}) {
  return (
    <ReceiptCard>
      <>
        <LedgerHeader counts={counts} status={status} onStatus={onStatus} />
        {state !== 'not-connected' && (
          <TextField
            type="search" aria-label="Search invoices" placeholder="Search by ref, buyer or description" fieldSize="dense" disabled={state === 'error'}
            shellClassName="mt-4 w-full text-[15px] sm:max-w-[360px]" prefix={<Search className="ml-3.5 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />}
            value={text} onChange={(e) => onText(e.target.value)}
          />
        )}

        {state === 'loading' && <LedgerSkeleton />}
        {state === 'error' && <LedgerEmpty title="Couldn’t load the invoices" text="Check your connection and try again." action={<Button variant="glass" onClick={onRetry} className="mt-4">Try again</Button>} />}
        {state === 'not-connected' && <LedgerEmpty title="Connect Stripe to see invoices here." />}
        {state === 'ready' && rows.length === 0 && (noneAtAll
          ? <LedgerEmpty title="No invoices yet." text="Invoices show up here as customers pay you." />
          : <LedgerEmpty title="No invoices match these filters." action={<Button variant="glass" onClick={onClear} className="mt-4">Clear filters</Button>} />)}

        {state === 'ready' && rows.length > 0 && (
          <>
            <div role="table" aria-label="Invoices" aria-rowcount={total + 1} className="mt-4">
              <div role="row" className={cn(HEAD, COLS)}>
                <span role="columnheader">Ref</span><span role="columnheader">Date</span><span role="columnheader">Buyer</span>
                <span role="columnheader" className="hidden min-[1440px]:block">Description</span>
                <span role="columnheader" className="text-right">Amount</span><span role="columnheader">Status</span><span role="columnheader" className="sr-only">Receipt</span>
              </div>
              {rows.map((inv) => <InvoiceRow key={inv.id} inv={inv} studioId={studioId} />)}
            </div>
            <div className="mt-3 border-t border-dashed border-site-ink/20"><Pagination large total={total} pageSize={PAGE_SIZE} page={page} /></div>
          </>
        )}
      </>
    </ReceiptCard>
  );
}

function InvoiceRow({ inv, studioId }: { inv: Invoice; studioId: string }) {
  const ref = invoiceRef(inv);
  const status = <Badge size="md" tone={STATUS_TONE[inv.status] ?? 'neutral'}>{STATUS_LABEL[inv.status] ?? inv.status}</Badge>;
  return (
    <div role="row" className={ROW}>
      {/* 1280px and wider: one line of cells */}
      <div className={cn('hidden min-h-[52px] items-center gap-x-3 py-1.5 text-[15px] text-site-ink2 xl:grid', COLS)}>
        <span role="cell" className="font-mono text-[13px] text-site-ink/60">{ref}</span>
        <span role="cell" className="whitespace-nowrap">{formatDate(inv.created * 1000)}</span>
        <span role="cell" className="min-w-0"><Buyer inv={inv} studioId={studioId} /></span>
        <span role="cell" className="hidden min-w-0 min-[1440px]:block">
          <Clip text={inv.description || 'Payment'} />
          {inv.campaign_name && <Clip text={inv.campaign_name} className="text-[12px] leading-4 text-site-ink/55" />}
        </span>
        <span role="cell" className="text-right"><Amount inv={inv} /></span>
        <span role="cell">{status}</span>
        <span role="cell" className="flex justify-end"><Receipts inv={inv} /></span>
      </div>
      {/* Narrower: a stacked item */}
      <div className="space-y-1.5 py-3.5 text-[15px] text-site-ink2 xl:hidden">
        <div className="flex items-start justify-between gap-3">
          <span className="min-w-0 text-[16px] font-medium"><Buyer inv={inv} studioId={studioId} /></span>
          <span className="shrink-0"><Amount inv={inv} /></span>
        </div>
        <p className="flex flex-wrap items-center gap-x-2 text-[14px] text-site-ink/60"><span className="font-mono text-[13px]">{ref}</span><span aria-hidden>·</span><span>{formatDate(inv.created * 1000)}</span></p>
        {(inv.description || inv.campaign_name) && <p className="truncate text-[14px] text-site-ink/70">{inv.description || 'Payment'}{inv.campaign_name ? ` · ${inv.campaign_name}` : ''}</p>}
        <div className="flex items-center justify-between gap-3">{status}<Receipts inv={inv} /></div>
      </div>
    </div>
  );
}

/** One line of text that truncates, with the full text in a tooltip. */
function Clip({ text, className }: { text: string; className?: string }) {
  return <Tooltip label={text}><span className={cn('block truncate', className)}>{text}</span></Tooltip>;
}

/** The buyer's name, linking to their lead when the invoice carries `metadata.lead_id`; "—" when there is no name. */
function Buyer({ inv, studioId }: { inv: Invoice; studioId: string }) {
  const name = buyerName(inv), leadId = buyerLeadId(inv);
  if (!name && !leadId) return <span className="text-site-ink/45" aria-label="No buyer">—</span>;
  const label = name || 'Unnamed lead';
  return leadId
    ? <Tooltip label={label}><Link href={leadHref(studioId, leadId)} className="block truncate hover:underline focus-visible:underline focus-visible:outline-none">{label}</Link></Tooltip>
    : <Clip text={label} />;
}

/** Paid shows what was paid, open and uncollectible what is due, in the invoice's own currency. */
function Amount({ inv }: { inv: Invoice }) {
  return (
    <span className={cn('whitespace-nowrap tabular-nums', inv.status === 'void' && 'text-site-ink/55')}>
      {formatMoney(invoiceAmount(inv), inv.currency)}{isDue(inv) && <span className="text-site-ink/55"> due</span>}
    </span>
  );
}

/** Icon links to Stripe's hosted invoice and its PDF (new tab), or "—". */
export function Receipts({ inv }: { inv: Invoice }) {
  const hosted = safeHref(inv.hosted_invoice_url), pdf = safeHref(inv.invoice_pdf), ref = invoiceRef(inv);
  if (!hosted && !pdf) return <span className="text-site-ink/45" aria-label="No receipt">—</span>;
  return (
    <span className="inline-flex items-center gap-0.5">
      {hosted && <IconButton href={hosted} target="_blank" label={`Open receipt ${ref}`}><ArrowUpRight /></IconButton>}
      {pdf && <IconButton href={pdf} target="_blank" label={`Download PDF ${ref}`}><FileText /></IconButton>}
    </span>
  );
}
