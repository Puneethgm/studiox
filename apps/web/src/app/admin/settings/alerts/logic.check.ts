// Self-check for Alerts & budget: `npx tsx src/app/admin/settings/alerts/logic.check.ts`
import assert from 'node:assert/strict';
import { alertTitle, alertKindLabel } from './alertTitle';
import { budgetMeter, durationText, fieldErrors, isDirty, noteSentence, spendOf, statusFrom, toThresholds, toValues } from './logic';

const v = toValues({ failureRatePct: 10, failureRateWindowMinutes: 15, dailySpendBudgetUsd: 10 });
assert.deepEqual(v, { pct: '10', mins: '15', budget: '10.00' });
assert.deepEqual(toValues({}), { pct: '', mins: '', budget: '' });
assert.deepEqual(toThresholds(v), { failureRatePct: 10, failureRateWindowMinutes: 15, dailySpendBudgetUsd: 10 });

const none = { pct: null, mins: null, budget: null };
assert.deepEqual(fieldErrors(v), none);
assert.deepEqual(fieldErrors({ pct: '0', mins: '1', budget: '0' }), none);
assert.deepEqual(fieldErrors({ pct: '100.5', mins: '0', budget: '10.505' }), { pct: 'Enter a number from 0 to 100', mins: 'Use at least 1 minute', budget: 'Enter an amount like 10 or 10.50' });
for (const bad of ['', '-1', 'ten', '1e2']) assert.ok(fieldErrors({ pct: bad, mins: bad, budget: bad }).pct && fieldErrors({ pct: bad, mins: bad, budget: bad }).budget, bad);
assert.ok(fieldErrors({ ...v, mins: '1.5' }).mins);

assert.ok(!isDirty(v, { pct: '10.0', mins: '15', budget: '10' }));
assert.ok(isDirty(v, { ...v, budget: '10.50' }));
assert.ok(isDirty(v, { ...v, pct: '' }));

assert.equal(noteSentence(v), 'Alerts fire when more than 10% of AI calls fail within 15 minutes, or a day’s spend passes $10.');
assert.equal(noteSentence({ pct: '101', mins: '1', budget: '10.5' }), 'Alerts fire when more than …% of AI calls fail within 1 minute, or a day’s spend passes $10.50.');
assert.equal(noteSentence({ pct: '5', mins: '', budget: '' }), 'Alerts fire when more than 5% of AI calls fail within … minutes, or a day’s spend passes $….');

const row = (date: string, costUsd: number, count = 10, extra = {}) => ({ provider: 'groq', model: 'm', count, successCount: count, avgLatencyMs: 1, tokensIn: 5, tokensOut: 5, costUsd, date, ...extra });
assert.deepEqual(spendOf({ stats: [row('2026-11-25', 1.2), row('2026-11-25', 3), row('2026-11-24', 50)] }, '2026-11-25'), { usd: 4.2, approx: false });
assert.deepEqual(spendOf({ stats: [] }, '2026-11-25'), { usd: 0, approx: false }, 'no calls today');
assert.equal(spendOf({ stats: [row('2026-11-25', 0)] }, '2026-11-25'), null, 'calls, but none priced: unknown, not $0');
assert.deepEqual(spendOf({ stats: [row('2026-11-25', 2, 10, { costEstimated: true })] }, '2026-11-25'), { usd: 2, approx: true });
assert.equal(spendOf({}, '2026-11-25'), null);
assert.equal(spendOf(null, '2026-11-25'), null);

assert.equal(budgetMeter(4.2, 10).ratio.toFixed(2), '0.42');
assert.equal(budgetMeter(4.2, 10).over, false);
assert.deepEqual(budgetMeter(10, 10), { ratio: 1, over: false });
assert.deepEqual(budgetMeter(4.2, 2), { ratio: 1, over: true });
assert.deepEqual(budgetMeter(0, 0), { ratio: 0, over: false });
assert.deepEqual(budgetMeter(0.01, 0), { ratio: 1, over: true });

const at = (mins: number) => new Date(Date.UTC(2026, 10, 1) + mins * 60_000).toISOString();
assert.deepEqual([0, 40, 60, 80, 180, 60 * 72].map((m) => durationText(at(0), at(m))), ['under a minute', '40 min', '1 h', '1 h 20 min', '3 h', '3 days']);
assert.equal(durationText(at(10), at(0)), '');
assert.equal(durationText('x', at(0)), '');

assert.deepEqual([statusFrom(null, 1), statusFrom(null, 0), statusFrom('resolved', 1), statusFrom('open', 0), statusFrom('junk', 0)], ['open', 'all', 'resolved', 'open', 'all']);

// Titles and the grey line under them: plain words, never a raw kind or key.
const a = (kind: string, detail: Record<string, unknown>) => ({ id: '1', kind, detail, createdAt: at(0) });
assert.equal(alertTitle(a('provider_failure_rate', { provider: 'gemini', failureRatePct: 45 })), 'Gemini failure rate 45%');
assert.equal(alertTitle(a('daily_spend', { spendUsd: 27.4, budgetUsd: 25 })), 'Daily spend $27.40 over $25 budget');
assert.deepEqual(['provider_failure_rate', 'daily_spend', 'something_new'].map(alertKindLabel), ['Provider failing', 'Over budget', 'AI alert']);
assert.doesNotMatch(alertTitle(a('key_rotation_due', { providerName: 'x', daysLeft: 3 })), /_|:|[a-z][A-Z]/);

console.log('settings alerts logic ok');
