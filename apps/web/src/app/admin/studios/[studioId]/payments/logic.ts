// Pure logic for the business Payments page: money, summary numbers, search and paging, links, CSV. No React, so
// logic.check.ts runs it with `npx tsx`.
import { PLATFORM_CURRENCY, PRESETS, type Invoice, type PayRange, type StatusTab } from '@/app/admin/payments/lib';
import type { BadgeTone } from '@/components/ui/Badge';
import type { MemberSubscription } from '@/lib/types';

export const PAGE_SIZE = 25;
/** The date-range pill's presets: the platform's without "Last 90 days". */
export const BUSINESS_PRESETS = PRESETS.filter((p) => p.key !== '90');

export interface Stats { outstandingSGD: number; lifetimePaidSGD: number; lifetimePaidTotal?: number }
export interface History { invoices: Invoice[]; stats: Stats }
export const NO_STATS: Stats = { outstandingSGD: 0, lifetimePaidSGD: 0, lifetimePaidTotal: 0 };

// ───────── Money ─────────
/** Stripe amounts are in the currency's smallest unit: 2 decimals for most (USD), 0 for JPY, 3 for KWD. */
export function minorDigits(currency: string): number {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: currency.toUpperCase() }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; }
}

/** An amount in minor units, in its own currency, in the viewer's locale. A currency code Intl doesn't know falls back to "CODE 12.34". */
export function formatMoney(minor: number, currency: string): string {
  const code = (currency || '').toUpperCase();
  const digits = minorDigits(code);
  const value = (Number.isFinite(minor) ? minor : 0) / 10 ** digits;
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(value); } catch { return `${code} ${value.toFixed(digits)}`.trim(); }
}

export function mostCommonCurrency(invoices: Pick<Invoice, 'currency'>[]): string | null {
  const n = new Map<string, number>();
  for (const i of invoices) { const c = i.currency?.toUpperCase(); if (c) n.set(c, (n.get(c) ?? 0) + 1); }
  let best: string | null = null, top = 0;
  for (const [c, k] of n) if (k > top) { best = c; top = k; }
  return best;
}

/** The business currency (Studio.currency from GET /me/studios/{id}); without one, the most common invoice currency; then the platform's. */
export const statsCurrency = (studioCurrency: string | undefined, invoices: Pick<Invoice, 'currency'>[]) =>
  studioCurrency?.trim().toUpperCase() || mostCommonCurrency(invoices) || PLATFORM_CURRENCY;

// ───────── Invoices ─────────
/** Paid invoices show what was paid; everything else shows what is owed. */
export const invoiceAmount = (i: Invoice) => (i.status === 'paid' ? i.amount_paid : i.amount_due);
/** "due" goes after the amount of an invoice still to be paid. */
export const isDue = (i: Invoice) => i.status === 'open' || i.status === 'uncollectible';
export const invoiceRef = (i: Invoice) => i.number || i.id.slice(0, 12);
export const buyerName = (i: Invoice) => i.buyer_name?.trim() || i.metadata?.customer_name?.trim() || '';
export const buyerLeadId = (i: Invoice) => i.metadata?.lead_id || null;
export const leadHref = (studioId: string, leadId: string) => `/admin/studios/${studioId}/leads/${encodeURIComponent(leadId)}`;
export const sortNewest = (invoices: Invoice[]) => [...invoices].sort((a, b) => b.created - a.created);
/** Every invoice for one lead, newest first (matched on `metadata.lead_id`, the field the billing history carries). */
export const leadInvoices = (invoices: Invoice[], leadId: string) => sortNewest(invoices.filter((i) => i.metadata?.lead_id === leadId));

/** Receipt links come from the API: only http(s) (or the demo's "#") become links. */
export function safeHref(url: string | undefined): string | null {
  if (!url) return null;
  if (url === '#') return url;
  try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? url : null; } catch { return null; }
}

export function matchesSearch(i: Invoice, q: string): boolean {
  const t = q.trim().toLowerCase();
  return !t || [invoiceRef(i), i.id, buyerName(i), i.description ?? ''].some((v) => v.toLowerCase().includes(t));
}
/** Status tab counts for the invoices that match the search. */
export function statusCounts(invoices: Invoice[], q: string): Record<StatusTab, number> {
  const c: Record<StatusTab, number> = { all: 0, paid: 0, open: 0, void: 0, uncollectible: 0 };
  for (const i of invoices) if (matchesSearch(i, q)) { c.all += 1; if (i.status in c) c[i.status as StatusTab] += 1; }
  return c;
}
export const filterInvoices = (invoices: Invoice[], status: StatusTab, q: string) =>
  invoices.filter((i) => (status === 'all' || i.status === status) && matchesSearch(i, q));

// ───────── Summary ─────────
/**
 * The three stat blocks. All time uses the API's totals (lifetimePaidTotal, falling back to lifetimePaidSGD, and outstandingSGD);
 * a date range sums the invoices in it that are in the business currency. "Last payment" is the newest *paid* invoice.
 */
export function summarize(invoices: Invoice[], stats: Stats | undefined, allTime: boolean, currency: string) {
  const cur = currency.toUpperCase();
  const paid = invoices.filter((i) => i.status === 'paid');
  const open = invoices.filter((i) => i.status === 'open');
  const sum = (rows: Invoice[], f: (i: Invoice) => number) => rows.filter((i) => i.currency?.toUpperCase() === cur).reduce((n, i) => n + f(i), 0);
  return {
    collected: allTime && stats ? stats.lifetimePaidTotal || stats.lifetimePaidSGD : sum(paid, (i) => i.amount_paid),
    outstanding: allTime && stats ? stats.outstandingSGD : sum(open, (i) => i.amount_due),
    paidCount: paid.length,
    openCount: open.length,
    lastPaid: paid.length ? Math.max(...paid.map((i) => i.created)) : null,
  };
}

// ───────── Paging and the URL ─────────
export const lastPage = (total: number, size = PAGE_SIZE) => Math.max(1, Math.ceil(total / size));
/** `?page=` → a positive whole number; anything else is page 1. */
export function parsePage(v: string | null): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}
export type PayTab = 'invoices' | 'subscriptions';
export const parseTab = (v: string | null): PayTab => (v === 'subscriptions' ? 'subscriptions' : 'invoices');
/** The URL params a range stands for (`range=7`, or `from`+`to`; all time leaves them out). */
export function rangePatch(r: PayRange): Record<string, string | null> {
  if (r.key === 'custom') return { range: null, from: r.from, to: r.to };
  return { range: r.key === 'all' ? null : r.key, from: null, to: null };
}

// ───────── Links ─────────
/** `{origin}/api/v1/webhooks/stripe/{studioId}`: the endpoint Stripe posts payment events to. */
export const webhookUrl = (origin: string, studioId: string) => `${origin}/api/v1/webhooks/stripe/${encodeURIComponent(studioId)}`;

export function campaignOrigin(shareUrl: string | undefined): string | null {
  try { const u = new URL(shareUrl ?? ''); return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null; } catch { return null; }
}
/**
 * The payment page a lead opens (the same page the assistant's own link points at), or null when the campaign has no valid link or nothing to point at.
 * The old /l/{business}/{campaign}/book page is retired and now redirects to it.
 */
export function paymentLink(shareUrl: string | undefined, studioSlug: string | undefined, leadId: string | undefined): string | null {
  const origin = campaignOrigin(shareUrl);
  return origin && studioSlug && leadId ? `${origin}/trial-details/${encodeURIComponent(leadId)}?studio=${encodeURIComponent(studioSlug)}` : null;
}

// ───────── Subscriptions ─────────
const UNIT: Record<string, string> = { day: 'day', week: 'week', month: 'month', year: 'year' };
/** "Every month", "Every 2 weeks". */
export function cadence(interval: string, count: number): string {
  const unit = UNIT[(interval || '').toLowerCase()] ?? ((interval || '').toLowerCase() || 'month');
  const n = Number.isFinite(count) && count >= 1 ? Math.floor(count) : 1;
  return n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
}

const SUB_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: 'Active', tone: 'success' },
  past_due: { label: 'Pending', tone: 'warning' },
  canceled: { label: 'Canceled', tone: 'danger' },
  superseded: { label: 'Replaced', tone: 'neutral' },
  completed: { label: 'Completed', tone: 'info' },
};
export const subStatus = (s: string) => SUB_STATUS[s] ?? { label: s || '—', tone: 'neutral' as BadgeTone };
/** Active rows show the next charge; past-due rows show when it will be retried; the rest show nothing. */
export const nextChargeKind = (s: MemberSubscription): 'charge' | 'retry' | null =>
  !s.nextRenewalAt ? null : s.subscriptionStatus === 'active' ? 'charge' : s.subscriptionStatus === 'past_due' ? 'retry' : null;

// ───────── CSV ─────────
/** One CSV cell: quoted when needed, and a leading = + - @ is defused so a buyer's name can't become a spreadsheet formula. */
const cell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function invoicesToCsv(invoices: Invoice[]): string {
  const rows: unknown[][] = [['Ref', 'Date', 'Buyer', 'Description', 'Campaign', 'Amount', 'Currency', 'Status', 'Receipt link', 'PDF link']];
  for (const i of invoices) {
    rows.push([
      invoiceRef(i), new Date(i.created * 1000).toISOString().slice(0, 10), buyerName(i), i.description ?? '', i.campaign_name ?? '',
      (invoiceAmount(i) / 10 ** minorDigits(i.currency)).toFixed(minorDigits(i.currency)), (i.currency ?? '').toUpperCase(), i.status,
      i.hosted_invoice_url === '#' ? '' : i.hosted_invoice_url ?? '', i.invoice_pdf === '#' ? '' : i.invoice_pdf ?? '',
    ]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}
