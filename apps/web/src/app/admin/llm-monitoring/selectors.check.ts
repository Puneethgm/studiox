// Self-check for the LLM monitor's selectors: `npx tsx src/app/admin/llm-monitoring/selectors.check.ts`.
import assert from 'node:assert';
import { formatMoney, formatRate, formatShare } from '@/lib/format';
import { alertTitle, buckets, businessRows, dayKeys, gauge, health, isApprox, providerRows, rowCost, sortAlerts, sortBusinesses, thresholdsLine, totals } from './selectors';
import type { LLMStat, LLMStudioStat } from './types';
import { pageWindow } from './PagerBar';

const row = (o: Partial<LLMStat>): LLMStat => ({ provider: 'claude', model: 'm', count: 100, successCount: 100, avgLatencyMs: 500, tokensIn: 10, tokensOut: 5, costUsd: 1, date: '2026-11-20', ...o });

// weighted latency, not an average of averages
const t = totals([row({ count: 100, avgLatencyMs: 100 }), row({ count: 300, avgLatencyMs: 500 })]);
assert.equal(t.avgLatencyMs, 400);

// rates never round up to 100% while something failed
assert.equal(formatRate(99996, 100000, 1), '99.9%'); assert.equal(formatRate(995, 1000, 0), '99%');
assert.equal(formatRate(100, 100, 1), '100.0%'); assert.equal(formatRate(0, 0), '—');
assert.equal(formatMoney(0.004), '<$0.01'); assert.equal(formatMoney(53.757), '$53.76'); assert.equal(formatMoney(1234.5), '$1,234.50');
assert.equal(formatMoney(3.2, { approx: true }), '~$3.20'); assert.equal(formatMoney(undefined), '—');
assert.equal(formatShare(0.004), '<1%'); assert.equal(formatShare(0.64), '64%');

// costs: missing and 0-with-activity are unpriced (no price table here); an API-flagged estimate is kept and marked
assert.deepEqual(rowCost(row({ costUsd: undefined })), { usd: 0, estimated: false, unpriced: true });
assert.equal(rowCost(row({ costUsd: 0 })).unpriced, true);
assert.equal(rowCost(row({ costUsd: 0, tokensIn: 0, tokensOut: 0 })).unpriced, false);
const mixed = totals([row({ costUsd: 3, costEstimated: true }), row({ costUsd: 1 }), row({ costUsd: 0, count: 50 })]);
assert.equal(mixed.cost.usd, 4); assert.equal(mixed.cost.estimatedUsd, 3); assert.equal(mixed.cost.unpricedCalls, 50); assert.ok(isApprox(mixed.cost));
assert.ok(!isApprox(totals([row({})]).cost));

// strips: a bar per day, weekly buckets past 45 days, empty days stay empty
const r30 = { from: '2026-10-26', to: '2026-11-24' }, r90 = { from: '2026-08-26', to: '2026-11-24' };
assert.equal(dayKeys(r30).length, 30); assert.equal(dayKeys({ from: '2026-11-24', to: '2026-11-24' }).length, 1);
const b30 = buckets([row({ date: '2026-11-20', count: 56, successCount: 31 })], r30);
assert.equal(b30.items.length, 30); assert.equal(b30.weekly, false);
const day = b30.items.find((b) => b.key === '2026-11-20')!; assert.equal(day.calls, 56); assert.equal(health(day.success, day.calls), 'bad');
assert.equal(b30.items[0]!.avgLatencyMs, null); assert.equal(health(0, 0), 'empty');
const b90 = buckets([], r90); assert.equal(b90.weekly, true); assert.equal(b90.items.length, 13);
assert.equal(health(99, 100), 'great'); assert.equal(health(98, 100), 'ok'); assert.equal(health(89, 100), 'bad');

// providers sorted by calls, main model first
const p = providerRows([row({ provider: 'a', count: 10 }), row({ provider: 'b', count: 90, model: 'x' }), row({ provider: 'b', count: 5, model: 'y' })], r30);
assert.deepEqual(p.map((x) => x.provider), ['b', 'a']); assert.equal(p[0]!.models[0]!.model, 'x');

// businesses: grouped (null id → Platform), shares add up, sortable
const s = (o: Partial<LLMStudioStat>): LLMStudioStat => ({ studioId: 'a', studioName: 'Alpha', provider: 'claude', model: 'm', count: 10, successCount: 10, avgLatencyMs: 100, tokensIn: 1, tokensOut: 1, costUsd: 3, ...o });
const biz = businessRows([s({}), s({ provider: 'groq', costUsd: 1 }), s({ studioId: 'b', studioName: 'Beta', costUsd: 4 }), s({ studioId: null, studioName: '', costUsd: 2 })]);
assert.equal(biz.length, 3); assert.ok(Math.abs(biz.reduce((n, b) => n + b.share, 0) - 1) < 1e-9);
assert.equal(biz.find((b) => b.studioId === null)!.name, 'Platform'); assert.equal(biz.find((b) => b.studioId === 'a')!.breakdown.length, 2);
assert.deepEqual(sortBusinesses(biz, 'cost', 'desc').map((b) => b.name), ['Alpha', 'Beta', 'Platform'].sort((x, y) => ({ Alpha: 4, Beta: 4, Platform: 2 } as Record<string, number>)[y]! - ({ Alpha: 4, Beta: 4, Platform: 2 } as Record<string, number>)[x]! || x.localeCompare(y)));
assert.deepEqual(sortBusinesses(biz, 'name', 'asc').map((b) => b.name), ['Alpha', 'Beta', 'Platform']);

// alerts: open first, newest first; titles and the thresholds line
const alerts = sortAlerts([
  { id: '1', kind: 'daily_spend', detail: { spendUsd: 12.4, budgetUsd: 10 }, createdAt: '2026-11-18T09:00:00Z', resolvedAt: '2026-11-18T12:00:00Z' },
  { id: '2', kind: 'provider_failure_rate', detail: { provider: 'gemini', failureRatePct: 45 }, createdAt: '2026-11-20T14:05:00Z' },
  { id: '3', kind: 'provider_failure_rate', detail: { provider: 'groq', failureRatePct: 18 }, createdAt: '2026-11-21T14:05:00Z' },
]);
assert.deepEqual(alerts.map((a) => a.id), ['3', '2', '1']);
assert.equal(alertTitle(alerts[1]!), 'Gemini failure rate 45%'); assert.equal(alertTitle(alerts[2]!), 'Daily spend $12.40 over $10 budget');
assert.equal(thresholdsLine({ failureRatePct: 10, failureRateWindowMinutes: 15, dailySpendBudgetUsd: 10 }), 'Alert at 10% failures over 15 min · $10 a day');
assert.equal(thresholdsLine(null), '');

// gauge: zones at 70% and 100%, the needle stops at 110% of the budget
assert.equal(gauge(1.84, 10).zone, 'ok'); assert.equal(gauge(7, 10).zone, 'near'); assert.equal(gauge(10.01, 10).zone, 'over');
assert.equal(gauge(50, 10).needle, 1); assert.equal(gauge(5.5, 10).needle, 0.5); assert.equal(gauge(5, 0).ratio, 0);
// pager: ellipsis in the middle, every page reachable near the ends
assert.deepEqual(pageWindow(1, 9), [1, 2, 3, 4, '…', 9]); assert.deepEqual(pageWindow(5, 9), [1, '…', 4, 5, 6, '…', 9]);
assert.deepEqual(pageWindow(9, 9), [1, '…', 6, 7, 8, 9]); assert.deepEqual(pageWindow(2, 3), [1, 2, 3]); assert.deepEqual(pageWindow(1, 1), [1]);
console.log('llm monitor selectors: OK');
