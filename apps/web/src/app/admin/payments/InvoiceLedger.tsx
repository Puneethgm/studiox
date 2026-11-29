'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { brandInitials } from '@/lib/color';
import { formatDate } from '@/lib/datetime';
import type { Studio } from '@/lib/types';
import { STATUS_TABS, businessName, invoiceCents, money, resolveStudio, type Invoice, type StatusTab } from './lib';

export const STATUS_TONE: Record<string, BadgeTone> = { paid: 'success', open: 'warning', uncollectible: 'danger' };
export const STATUS_LABEL: Record<string, string> = { paid: 'Paid', open: 'Open', void: 'Void', uncollectible: 'Uncollectible', draft: 'Draft' };
const PAGE = 10;

export type LedgerState = 'loading' | 'error' | 'not-connected' | 'ready';

/** The receipt card every invoice list sits in: a perforated top edge (the platform and business pages share it). */
export function ReceiptCard({ children }: { children: ReactNode }) {
  return (
    // drop-shadow on the wrapper (a mask on the card would clip a box-shadow)
    <section aria-label="Invoices" className="[filter:drop-shadow(0_20px_30px_rgba(0,0,0,.04))_drop-shadow(0_3px_8px_rgba(0,0,0,.06))]">
      {/* top edge: a row of half-circle bites, like a torn receipt */}
      <div className="bg-white px-4 pb-5 pt-9 [mask:radial-gradient(circle_7px_at_10px_0,#0000_97%,#000)_0_0/20px_100%_repeat-x] sm:px-5 rounded-b-[24px]" style={{ WebkitMask: 'radial-gradient(circle 7px at 10px 0, #0000 97%, #000) 0 0 / 20px 100% repeat-x' }}>
        {children}
      </div>
    </section>
  );
}

/** "Invoices" and the status tabs with counts. */
export function LedgerHeader({ counts, status, onStatus }: { counts: Record<StatusTab, number>; status: StatusTab; onStatus: (s: StatusTab) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-[26px] font-normal leading-none tracking-[-0.02em] text-site-ink2">Invoices</h2>
      <Tabs label="Invoice status" items={STATUS_TABS.map((t) => ({ ...t, count: counts[t.key] }))} value={status} onChange={onStatus} />
    </div>
  );
}

/** The loading placeholder: six rows. */
export function LedgerSkeleton() {
  return (
    <div className="mt-5 animate-pulse space-y-2" aria-busy="true">
      {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-11 rounded-lg bg-site-ink/[0.05]" />)}
    </div>
  );
}

/** The receipt-style invoice list: a perforated top edge, status tabs with counts, 52px rows of 15px text (the admin table scale) and a "Load more" footer. */
export function InvoiceLedger({ state, invoices, counts, status, onStatus, studios, visible, onMore, filtered, onRetry }: {
  state: LedgerState; invoices: Invoice[]; counts: Record<StatusTab, number>; status: StatusTab; onStatus: (s: StatusTab) => void;
  studios: Studio[]; visible: number; onMore: () => void; filtered: boolean; onRetry: () => void;
}) {
  const shown = invoices.slice(0, visible);
  return (
    <ReceiptCard>
      <>
        <LedgerHeader counts={counts} status={status} onStatus={onStatus} />

        {state === 'loading' && <LedgerSkeleton />}
        {state === 'error' && <LedgerEmpty title="Couldn’t load the invoices" action={<Button variant="glass" onClick={onRetry} className="mt-4">Try again</Button>} />}
        {state === 'not-connected' && <LedgerEmpty title="Connect Stripe to start collecting plans" text="Once the gateway is connected, every business plan invoice appears here." />}
        {state === 'ready' && shown.length === 0 && (
          <LedgerEmpty title={filtered || status !== 'all' ? 'No invoices in this period' : 'No invoices yet'} text={filtered || status !== 'all' ? 'Try another date range or status.' : 'Plan invoices show up here as businesses are billed.'} />
        )}

        {state === 'ready' && shown.length > 0 && (
          <>
            <div className="relative mt-4 overflow-x-auto no-scrollbar">
              <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
                <thead>
                  <tr className="text-[14px] text-site-ink/55">
                    <th className="h-9 pr-2 font-normal">Invoice</th><th className="h-9 pr-2 font-normal">Date</th><th className="h-9 pr-2 font-normal">Business</th>
                    <th className="hidden h-9 pr-2 font-normal lg:table-cell xl:hidden min-[1440px]:table-cell">Description</th><th className="h-9 pr-2 font-normal">Amount</th><th className="h-9 pr-2 font-normal">Status</th><th className="h-9 text-right font-normal"><span className="sr-only">Links</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((inv) => {
                    const studio = resolveStudio(inv, studios), name = businessName(inv, studio);
                    const due = inv.status === 'open' || inv.status === 'uncollectible' || inv.status === 'draft';
                    return (
                      <tr key={inv.id} className="h-[52px] border-t border-site-ink/[0.07] text-site-ink2 transition-colors hover:bg-site-ink/[0.03]">
                        <td className="whitespace-nowrap pr-2 font-mono text-[13px] text-site-ink/60">{inv.number || inv.id.slice(0, 12)}</td>
                        <td className="whitespace-nowrap pr-2">{formatDate(inv.created * 1000)}</td>
                        <td className="max-w-[180px] pr-2">
                          <span className="flex items-center gap-2">
                            <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-site-sand text-[12px] font-semibold">{brandInitials(name)}</span>
                            {studio ? <Link href={`/admin/studios/${studio.id}`} className="line-clamp-2 break-words leading-5 hover:underline" title={name}>{name}</Link> : <span className="line-clamp-2 break-words leading-5" title={name}>{name}</span>}
                          </span>
                        </td>
                        <td className="hidden max-w-[170px] pr-2 lg:table-cell xl:hidden min-[1440px]:table-cell">
                          <span className="line-clamp-2 break-words leading-5" title={inv.description}>{inv.description || 'Payment'}</span>
                          {inv.campaign_name && <Badge className="mt-0.5 max-w-full truncate">{inv.campaign_name}</Badge>}
                        </td>
                        <td className="whitespace-nowrap pr-2 tabular-nums">{money(invoiceCents(inv), inv.currency)}{due && <span className="text-site-ink/55"> due</span>}</td>
                        <td className="pr-2"><Badge tone={STATUS_TONE[inv.status] ?? 'neutral'} className="h-6 px-3 text-[13px]">{STATUS_LABEL[inv.status] ?? inv.status}</Badge></td>
                        <td className="whitespace-nowrap text-right">
                          {inv.hosted_invoice_url || inv.invoice_pdf ? (
                            <span className="inline-flex items-center justify-end gap-3">
                              {inv.hosted_invoice_url && <a href={inv.hosted_invoice_url} target="_blank" rel="noreferrer" aria-label={`Open ${inv.number || 'invoice'}`} title="Open invoice" className="text-site-ink/70 hover:text-site-ink2"><ArrowUpRight className="h-4 w-4" /></a>}
                              {inv.invoice_pdf && <a href={inv.invoice_pdf} target="_blank" rel="noreferrer" className="text-site-ink/70 hover:text-site-ink2 hover:underline">PDF</a>}
                            </span>
                          ) : <span className="text-site-ink/40">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-dashed border-site-ink/20 pt-4 text-[14px] text-site-ink/60">
              <span>Showing {shown.length} of {invoices.length}</span>
              {shown.length < invoices.length && <Button variant="glass" onClick={onMore}>Load more</Button>}
            </div>
          </>
        )}
      </>
    </ReceiptCard>
  );
}

export const LEDGER_PAGE = PAGE;

/** A dashed empty / error panel inside the ledger. */
export function LedgerEmpty({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="mt-6 flex min-h-[180px] flex-col items-center justify-center rounded-[16px] border border-dashed border-site-ink/20 px-6 py-8 text-center">
      <p className="text-[16px] text-site-ink2">{title}</p>
      {text && <p className="mt-1 max-w-[40ch] text-[14px] text-site-ink/60">{text}</p>}
      {action}
    </div>
  );
}
