// Pure helpers for the platform Payments page ("The ledger"): range in the URL, money, plan prices, CSV.
import type { Studio } from '@/lib/types';

/** One Stripe invoice as GET …/billing/history returns it (amounts in the currency's smallest unit). */
export interface Invoice {
  id: string;
  number: string;
  amount_due: number;
  amount_paid: number;
  currency: string;
  status: string;
  created: number;
  hosted_invoice_url: string;
  invoice_pdf: string;
  description?: string;
  buyer_name?: string;
  campaign_name?: string;
  campaign_slug?: string;
  metadata?: Record<string, string>;
}

// ───────── Range (kept in the URL: ?range=today|7|30|90 or ?from=YYYY-MM-DD&to=YYYY-MM-DD; none = all time) ─────────
export type RangeKey = 'all' | 'today' | '7' | '30' | '90' | 'custom';
export interface PayRange { key: RangeKey; from: string; to: string; label: string }

export const PRESETS: { key: Exclude<RangeKey, 'custom'>; label: string }[] = [
  { key: 'all', label: 'All time' }, { key: 'today', label: 'Today' }, { key: '7', label: 'Last 7 days' }, { key: '30', label: 'Last 30 days' }, { key: '90', label: 'Last 90 days' },
];
const DAYS: Record<string, number> = { today: 1, '7': 7, '30': 30, '90': 90 };

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseYmd = (s: string | null) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) || ymd(d) !== s ? null : d; // rejects 2026-02-31
};
const dm = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export function customLabel(from: Date, to: Date) {
  if (from.toDateString() === to.toDateString()) return `${dm(to)} ${to.getFullYear()}`;
  return from.getFullYear() === to.getFullYear() ? `${dm(from)} – ${dm(to)} ${to.getFullYear()}` : `${dm(from)} ${from.getFullYear()} – ${dm(to)} ${to.getFullYear()}`;
}

/** A valid custom range (from ≤ to ≤ today) wins; else a preset (from `presets`); default all time. */
export function parseRange(sp: URLSearchParams, now = new Date(), presets = PRESETS): PayRange {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = parseYmd(sp.get('from')), to = parseYmd(sp.get('to'));
  if (from && to && from <= to && to <= today) return { key: 'custom', from: ymd(from), to: ymd(to), label: customLabel(from, to) };
  const key = (presets.map((p) => p.key) as string[]).includes(sp.get('range') ?? '') ? (sp.get('range') as Exclude<RangeKey, 'custom'>) : 'all';
  if (key === 'all') return { key, from: '', to: '', label: 'All time' };
  const start = new Date(today); start.setDate(start.getDate() - (DAYS[key]! - 1));
  return { key, from: ymd(start), to: ymd(today), label: presets.find((p) => p.key === key)!.label };
}

/** Unix seconds for the billing-history query; none for all time. */
export function rangeToUnix(r: PayRange): { startDate?: number; endDate?: number } {
  if (r.key === 'all') return {};
  const s = new Date(`${r.from}T00:00:00`), e = new Date(`${r.to}T23:59:59`);
  return { startDate: Math.floor(s.getTime() / 1000), endDate: Math.floor(e.getTime() / 1000) };
}

export type StatusTab = 'all' | 'paid' | 'open' | 'void' | 'uncollectible';
export const STATUS_TABS: { key: StatusTab; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'paid', label: 'Paid' }, { key: 'open', label: 'Open' }, { key: 'void', label: 'Void' }, { key: 'uncollectible', label: 'Uncollectible' },
];
export const parseStatus = (v: string | null): StatusTab => (STATUS_TABS.some((t) => t.key === v) ? (v as StatusTab) : 'all');

/** The page's query string for this range + tab (defaults are left out). */
export function pageQuery(r: PayRange, status: StatusTab) {
  const p = new URLSearchParams();
  if (r.key === 'custom') { p.set('from', r.from); p.set('to', r.to); } else if (r.key !== 'all') p.set('range', r.key);
  if (status !== 'all') p.set('status', status);
  const q = p.toString();
  return q ? `?${q}` : '';
}

// ───────── Money: one helper, the platform currency by default, the code shown when an invoice differs ─────────
export const PLATFORM_CURRENCY = 'SGD';
/** "$99.00" in SGD, "US$99.00" in USD (en-SG puts the code on any non-platform currency). `whole` drops ".00". */
export function money(cents: number, currency = PLATFORM_CURRENCY, whole = false) {
  const value = cents / 100;
  return new Intl.NumberFormat('en-SG', { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: whole && Number.isInteger(value) ? 0 : 2, maximumFractionDigits: whole && Number.isInteger(value) ? 0 : 2 }).format(value);
}

// ───────── Plans ─────────
export const PLAN_ORDER = ['starter', 'grow', 'scale', 'enterprise', 'past_due', 'canceled'] as const;
export const PLAN_LABEL: Record<string, string> = { starter: 'Starter', grow: 'Grow', scale: 'Scale', enterprise: 'Enterprise', past_due: 'Past due', canceled: 'Canceled' };
/** Used only if GET /api/v1/public/platform/plans is unavailable (same prices as the pricing page fallback). */
export const FALLBACK_PRICES: Record<string, number> = { starter: 49, grow: 99, scale: 199, enterprise: 399 };

export function pricesFromPlans(data: unknown): Record<string, number> {
  if (!Array.isArray(data) || data.length === 0) return FALLBACK_PRICES;
  const out: Record<string, number> = {};
  for (const p of data as { name?: string; price?: number }[]) if (p?.name && typeof p.price === 'number') out[p.name.toLowerCase()] = p.price;
  return Object.keys(out).length ? out : FALLBACK_PRICES;
}

export function tierCounts(studios: Studio[]) {
  const counts: Record<string, number> = {};
  for (const s of studios) { const t = (s.subscriptionTier ?? 'starter').toLowerCase(); counts[t] = (counts[t] ?? 0) + 1; }
  return counts;
}
/** Estimated monthly recurring revenue in cents: the plan price of every business on a paid plan. */
export function estMonthly(studios: Studio[], prices: Record<string, number>) {
  return studios.reduce((sum, s) => sum + Math.round((prices[(s.subscriptionTier ?? '').toLowerCase()] ?? 0) * 100), 0);
}

// ───────── Invoices ─────────
export function resolveStudio(inv: Invoice, studios: Studio[]) {
  const id = inv.metadata?.studio_id;
  return (id ? studios.find((s) => s.id === id) : undefined) ?? studios.find((s) => !!inv.buyer_name && s.name.toLowerCase() === inv.buyer_name.toLowerCase());
}
export const businessName = (inv: Invoice, studio?: Studio) => studio?.name ?? inv.buyer_name ?? inv.metadata?.customer_name ?? 'Guest';
/** Paid invoices show what was paid; everything else shows what is due. */
export const invoiceCents = (inv: Invoice) => (inv.status === 'paid' ? inv.amount_paid : inv.amount_due);

export function invoicesToCsv(invoices: Invoice[], studios: Studio[]) {
  const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['Invoice', 'Date', 'Business', 'Description', 'Amount', 'Currency', 'Status', 'Invoice link', 'PDF link']];
  for (const i of invoices) {
    rows.push([i.number || i.id.slice(0, 12), new Date(i.created * 1000).toISOString().slice(0, 10), businessName(i, resolveStudio(i, studios)), i.description ?? '', (invoiceCents(i) / 100).toFixed(2), i.currency.toUpperCase(), i.status, i.hosted_invoice_url === '#' ? '' : i.hosted_invoice_url, i.invoice_pdf === '#' ? '' : i.invoice_pdf]);
  }
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}

// ───────── Gateway ─────────
export interface Gateway { stripeAccountId: string; stripePublishableKey: string; hasStripeSecretKey: boolean; hasStripeWebhookSecret: boolean }
export const isConnected = (g: Gateway) => !!(g.stripeAccountId && g.hasStripeSecretKey);
/** "acct_••••" plus the last 4 characters. */
export const maskAccount = (id: string) => (id ? `acct_••••${id.slice(-4)}` : '');
export const gatewayMode = (pk: string): 'live' | 'test' | null => (pk.startsWith('pk_live_') ? 'live' : pk.startsWith('pk_test_') ? 'test' : null);
