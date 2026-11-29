import type { PlatformAlert } from '../ai-provider-actions';

const PROVIDERS: Record<string, string> = { gemini: 'Gemini', groq: 'Groq', claude: 'Claude', openai: 'OpenAI' };
const sentence = (s: string) => { const t = s.replace(/_/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const providerName = (p: unknown) => (typeof p === 'string' && p ? PROVIDERS[p.toLowerCase()] ?? sentence(p) : 'A provider');
const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** "failureRatePct: 45" -> "failure rate 45%", "provider: groq" -> "provider Groq": a detail value in plain words. */
function detailWords(key: string, v: unknown): string {
  const words = key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase().trim();
  if (key === 'provider') return `provider ${providerName(v)}`;
  const n = num(v);
  if (/pct$/i.test(key) && n !== null) return `${words.replace(/ pct$/, '')} ${+n.toFixed(1)}%`;
  if (/usd$/i.test(key) && n !== null) return `${words.replace(/ usd$/, '')} ${money(n)}`;
  return `${words} ${String(v)}`;
}

/** The grey line under a title. */
export const alertKindLabel = (kind: string) => (kind === 'provider_failure_rate' ? 'Provider failing' : kind === 'daily_spend' ? 'Over budget' : 'AI alert');

/** What the alert says, from `kind` + `detail`. Never a raw key. */
export function alertTitle(a: PlatformAlert): string {
  const d = a.detail ?? {};
  if (a.kind === 'provider_failure_rate') {
    const pct = num(d.failureRatePct);
    return `${providerName(d.provider)} failure rate ${pct === null ? 'high' : `${+pct.toFixed(1)}%`}`;
  }
  if (a.kind === 'daily_spend') {
    const spend = num(d.spendUsd), budget = num(d.budgetUsd);
    return spend !== null && budget !== null ? `Daily spend ${money(spend)} over ${money(budget)} budget` : 'Daily spend over budget';
  }
  const extra = Object.entries(d)
    .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v) && v !== '')
    .map(([k, v]) => detailWords(k, v));
  return [sentence(a.kind) || 'Alert', ...extra].join(' · ');
}
