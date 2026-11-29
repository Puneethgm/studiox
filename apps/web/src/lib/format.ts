// One place for the numbers the admin screens show (LLM monitor first; reuse it for Payments etc.).
// Pinned to en-US so server and browser render the same text.

const INT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const MONEY = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 2,760 · 0 · "—" for NaN. */
export function formatInt(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? INT.format(Math.round(n)) : '—';
}

/** $53.76 · $1,234.50 · <$0.01 for a tiny amount · "~$3.20" when part of it is estimated · "—" when unknown. */
export function formatMoney(usd: number | null | undefined, opts: { approx?: boolean } = {}): string {
  if (typeof usd !== 'number' || !Number.isFinite(usd)) return '—';
  const p = opts.approx ? '~' : '';
  if (usd <= 0) return `${p}$0.00`;
  if (usd < 0.01) return `${p}<$0.01`;
  return `${p}$${MONEY.format(usd)}`;
}

/** 581 ms */
export function formatMs(ms: number | null | undefined): string {
  return typeof ms === 'number' && Number.isFinite(ms) ? `${INT.format(Math.round(ms))} ms` : '—';
}

/** A rate from counts: "99.4%" (digits=1) or "99%" (digits=0). Never shows 100% while anything failed; "—" with no calls. */
export function formatRate(part: number, whole: number, digits = 0): string {
  if (!whole || whole <= 0) return '—';
  const pct = (part / whole) * 100;
  const step = 10 ** -digits;
  const shown = part < whole && Math.round(pct / step) * step >= 100 ? 100 - step : pct;
  return `${shown.toFixed(digits)}%`;
}

/** 0.64 → "64%", and "<1%" for a non-zero share under one percent. */
export function formatShare(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return '0%';
  const pct = ratio * 100;
  return pct < 1 ? '<1%' : `${Math.round(pct)}%`;
}
