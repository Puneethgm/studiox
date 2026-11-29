// Self-check for the business Payments logic: `npx tsx "src/app/admin/studios/[studioId]/payments/logic.check.ts"`.
import assert from 'node:assert';
import type { Invoice } from '@/app/admin/payments/lib';
import type { MemberSubscription } from '@/lib/types';
import {
  BUSINESS_PRESETS, buyerLeadId, buyerName, cadence, filterInvoices, formatMoney, invoiceAmount, invoicesToCsv, isDue, lastPage, leadInvoices,
  matchesSearch, mostCommonCurrency, nextChargeKind, parsePage, paymentLink, rangePatch, safeHref, statsCurrency, statusCounts, subStatus, summarize,
  webhookUrl,
} from './logic';

const inv = (o: Partial<Invoice> & { id: string }): Invoice => ({
  number: '', amount_due: 0, amount_paid: 0, currency: 'usd', status: 'paid', created: 1_700_000_000, hosted_invoice_url: '', invoice_pdf: '', ...o,
});
const list = [
  inv({ id: 'a', number: 'HC-1', amount_due: 2900, amount_paid: 2900, created: 300, buyer_name: 'Alex Rivera', description: 'Coffee subscription', metadata: { lead_id: 'lead-1' } }),
  inv({ id: 'b', number: 'HC-2', amount_due: 4800, status: 'open', created: 200, metadata: { customer_name: 'Zoë', lead_id: 'lead-2' } }),
  inv({ id: 'c', number: 'HC-3', amount_due: 1500, status: 'void', created: 100, buyer_name: '=HYPERLINK("x")' }),
  inv({ id: 'd', number: 'HC-4', amount_due: 9900, amount_paid: 9900, created: 50, currency: 'gbp' }),
  inv({ id: 'e', number: 'HC-5', amount_due: 700, status: 'uncollectible', created: 10 }),
];

// money: the invoice's own currency, in the right minor unit, never a hardcoded one
assert.match(formatMoney(2900, 'usd'), /29\.00/);
assert.match(formatMoney(2900, 'USD'), /\$|US/);
assert.match(formatMoney(2900, 'gbp'), /£/);
assert.match(formatMoney(2900, 'jpy'), /2,?900/, 'JPY has no minor unit');
assert.doesNotMatch(formatMoney(2900, 'jpy'), /\.00/);
assert.match(formatMoney(12345, 'kwd'), /12\.345/, 'KWD has three');
assert.equal(formatMoney(1234, 'XXBAD!'), 'XXBAD! 12.34', 'an unknown code falls back to plain text');
assert.equal(mostCommonCurrency(list), 'USD');
assert.equal(statsCurrency('sgd', list), 'SGD', 'the business currency wins');
assert.equal(statsCurrency(undefined, list), 'USD', 'else the most common invoice currency');
assert.equal(statsCurrency('', []), 'SGD', 'else the platform default (the same fallback Plans and Offers use)');

// amounts: paid shows paid, others show what is owed
assert.equal(invoiceAmount(list[0]!), 2900); assert.equal(invoiceAmount(list[1]!), 4800); assert.equal(invoiceAmount(list[2]!), 1500);
assert.deepEqual(list.map(isDue), [false, true, false, false, true]);

// buyer: name, then metadata.customer_name, else empty; the lead link needs metadata.lead_id
assert.equal(buyerName(list[0]!), 'Alex Rivera'); assert.equal(buyerName(list[1]!), 'Zoë'); assert.equal(buyerName(list[4]!), '');
assert.equal(buyerLeadId(list[0]!), 'lead-1'); assert.equal(buyerLeadId(list[2]!), null);

// summary: all time uses the API totals, a range sums invoices in the business currency, last payment is the newest PAID invoice
const stats = { outstandingSGD: 4800, lifetimePaidSGD: 0, lifetimePaidTotal: 12800 };
const all = summarize(list, stats, true, 'USD');
assert.equal(all.collected, 12800); assert.equal(all.outstanding, 4800); assert.equal(all.paidCount, 2); assert.equal(all.openCount, 1); assert.equal(all.lastPaid, 300);
const ranged = summarize(list, stats, false, 'USD');
assert.equal(ranged.collected, 2900, 'the GBP invoice is not summed into USD'); assert.equal(ranged.outstanding, 4800);
assert.equal(summarize(list.filter((i) => i.status !== 'paid'), stats, false, 'USD').lastPaid, null, 'no paid invoice, no last payment');
assert.equal(summarize([], undefined, true, 'USD').collected, 0);
assert.equal(summarize(list, { outstandingSGD: 0, lifetimePaidSGD: 777, lifetimePaidTotal: 0 }, true, 'USD').collected, 777, 'falls back to lifetimePaidSGD when the total is 0');

// search and status tabs
assert.ok(matchesSearch(list[0]!, 'rivera')); assert.ok(matchesSearch(list[0]!, 'hc-1')); assert.ok(matchesSearch(list[0]!, 'COFFEE')); assert.ok(!matchesSearch(list[0]!, 'nope'));
assert.deepEqual(statusCounts(list, ''), { all: 5, paid: 2, open: 1, void: 1, uncollectible: 1 });
assert.deepEqual(statusCounts(list, 'hc-2'), { all: 1, paid: 0, open: 1, void: 0, uncollectible: 0 }, 'counts follow the search');
assert.deepEqual(filterInvoices(list, 'paid', '').map((i) => i.id), ['a', 'd']);
assert.deepEqual(filterInvoices(list, 'all', 'hc-3').map((i) => i.id), ['c']);

// payment history for a lead: by metadata.lead_id, newest first, whatever the loaded date range
const more = [...list, inv({ id: 'f', created: 999, metadata: { lead_id: 'lead-1' } })];
assert.deepEqual(leadInvoices(more, 'lead-1').map((i) => i.id), ['f', 'a']);
assert.deepEqual(leadInvoices(more, 'lead-9'), []);

// paging: 25 per page, bad values are page 1, the last page is never 0
assert.equal(lastPage(0), 1); assert.equal(lastPage(25), 1); assert.equal(lastPage(26), 2); assert.equal(lastPage(100), 4);
assert.equal(parsePage(null), 1); assert.equal(parsePage('0'), 1); assert.equal(parsePage('-3'), 1); assert.equal(parsePage('2.5'), 1); assert.equal(parsePage('abc'), 1); assert.equal(parsePage('3'), 3);

// the URL for a range
assert.deepEqual(rangePatch({ key: 'all', from: '', to: '', label: 'All time' }), { range: null, from: null, to: null });
assert.deepEqual(rangePatch({ key: '7', from: 'x', to: 'y', label: 'Last 7 days' }), { range: '7', from: null, to: null });
assert.deepEqual(rangePatch({ key: 'custom', from: '2026-11-01', to: '2026-11-09', label: '' }), { range: null, from: '2026-11-01', to: '2026-11-09' });
assert.deepEqual(BUSINESS_PRESETS.map((p) => p.key), ['all', 'today', '7', '30'], 'no 90 days on the business page');

// links: built safely, never a LEAD_ID placeholder
assert.equal(paymentLink('https://example.com/l/harbour-cafe/first-visit', 'harbour-cafe', 'lead-1'), 'https://example.com/trial-details/lead-1?studio=harbour-cafe');
assert.equal(paymentLink('https://example.com/l/x', 'a b', 'lead/1'), 'https://example.com/trial-details/lead%2F1?studio=a%20b', 'ids are encoded');
assert.equal(paymentLink('', 'harbour-cafe', 'lead-1'), null, 'no shareUrl');
assert.equal(paymentLink('not a url', 'harbour-cafe', 'lead-1'), null, 'an invalid shareUrl does not throw');
assert.equal(paymentLink('javascript:alert(1)', 'harbour-cafe', 'lead-1'), null, 'only http(s)');
assert.equal(paymentLink('https://example.com/l/x', 'harbour-cafe', undefined), null, 'no lead, no link');
assert.equal(webhookUrl('https://app.example.com', 'studio-1'), 'https://app.example.com/api/v1/webhooks/stripe/studio-1');
assert.equal(safeHref('https://invoice.stripe.com/i/x'), 'https://invoice.stripe.com/i/x'); assert.equal(safeHref('#'), '#');
assert.equal(safeHref('javascript:alert(1)'), null); assert.equal(safeHref(''), null); assert.equal(safeHref(undefined), null);

// subscriptions: "Every month", "Every 2 weeks", never "Every 1 Month"
assert.equal(cadence('month', 1), 'Every month'); assert.equal(cadence('week', 2), 'Every 2 weeks'); assert.equal(cadence('year', 1), 'Every year');
assert.equal(cadence('', 0), 'Every month'); assert.equal(cadence('day', -4), 'Every day'); assert.equal(cadence('fortnight', 3), 'Every 3 fortnights');
assert.deepEqual(subStatus('past_due'), { label: 'Pending', tone: 'warning' }); assert.equal(subStatus('weird').label, 'weird'); assert.equal(subStatus('').label, '—');
const sub = (subscriptionStatus: string, nextRenewalAt: string | null) => ({ subscriptionStatus, nextRenewalAt }) as MemberSubscription;
assert.equal(nextChargeKind(sub('active', '2026-12-01')), 'charge'); assert.equal(nextChargeKind(sub('past_due', '2026-12-01')), 'retry');
assert.equal(nextChargeKind(sub('canceled', '2026-12-01')), null); assert.equal(nextChargeKind(sub('active', null)), null);

// CSV: quoted, and a formula in a buyer name is defused
const csv = invoicesToCsv([list[0]!, list[2]!]).split('\n');
assert.equal(csv[0], 'Ref,Date,Buyer,Description,Campaign,Amount,Currency,Status,Receipt link,PDF link');
assert.match(csv[1]!, /^HC-1,1970-01-01,Alex Rivera,Coffee subscription,,29\.00,USD,paid,,$/);
assert.match(csv[2]!, /'=HYPERLINK\(""x""\)/, 'the formula starts with an apostrophe and its quotes are doubled');
assert.match(csv[2]!, /,15\.00,USD,void,/, 'a void invoice shows its nominal amount');

console.log('business payments logic ok');
