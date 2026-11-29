// Run: npx tsx src/app/admin/crm-integrations/crm-data.check.ts
import assert from 'node:assert';
import { cableWidth, fmt, fromRows, hasOp, isFlat, mapPool, pageRows, parseMapping, plural, readiness, summarize, toRows, validateDetails, type ConnRow } from './crm-data';
import type { CrmOperation } from './types';

const op = (operationKey: CrmOperation['operationKey'], reviewed: boolean) => ({ operationKey, reviewed }) as CrmOperation;
const r = readiness([op('create_lead', true), op('register_user', true), op('purchase_membership', false)]);
assert.deepEqual(r.states, ['reviewed', 'reviewed', 'review', 'missing', 'missing', 'missing']);
assert.equal(r.found, 3); assert.equal(r.reviewed, 2);
assert.equal(readiness(undefined).found, 0);
assert.ok(hasOp([op('create_lead', false)], 'create_lead')); assert.ok(!hasOp([], 'create_lead'));

const ok = { baseUrl: 'https://api.x.com', authType: 'bearer', fields: [{ key: 'a', label: '', secret: true }], loginPath: '' };
assert.deepEqual(validateDetails(ok), {});
assert.ok(validateDetails({ ...ok, baseUrl: 'http://api.x.com' }).baseUrl, 'http is rejected');
assert.ok(validateDetails({ ...ok, baseUrl: 'api.x.com' }).baseUrl, 'no scheme is rejected');
assert.ok(validateDetails({ ...ok, fields: [{ ...ok.fields[0]!, key: ' ' }] })['field-0'], 'empty key');
assert.ok(validateDetails({ ...ok, fields: [ok.fields[0]!, ok.fields[0]!] })['field-1'], 'duplicate key flagged on the second');
assert.ok(validateDetails({ ...ok, authType: 'token_exchange', loginPath: 'login' }).loginPath, 'login path needs a slash');
assert.deepEqual(validateDetails({ ...ok, authType: 'token_exchange', loginPath: '/login' }), {});

assert.ok(isFlat({ a: 'x' })); assert.ok(!isFlat({ a: { b: 'x' } }));
assert.deepEqual(fromRows(toRows({ id: '$.data._id' })), { id: '$.data._id' });
assert.deepEqual(fromRows([{ key: '', path: 'x' }, { key: ' a ', path: 'y' }]), { a: 'y' }, 'blank keys dropped, keys trimmed');
assert.equal(parseMapping('{'), null); assert.equal(parseMapping('[1]'), null); assert.deepEqual(parseMapping(''), {});
assert.equal(plural(1, 'business', 'businesses'), '1 business'); assert.equal(plural(3, 'CRM'), '3 CRMs');

// Scale helpers.
assert.equal(fmt(1240), '1,240');
assert.equal(cableWidth(1), 1.5); assert.equal(cableWidth(500), 4); assert.equal(cableWidth(5000), 4, 'capped at 4px');
assert.ok(cableWidth(100) > cableWidth(10) && cableWidth(10) > cableWidth(1), 'grows with the count');
const rows: ConnRow[] = [
  { studioId: 'a', studioName: 'Alpha', crmProviderId: 'g', connectedAt: '2026-02-01' }, { studioId: 'b', studioName: 'Bravo', crmProviderId: 'g', connectedAt: '2026-01-01' },
  { studioId: 'c', studioName: 'Charlie', crmProviderId: 'x', connectedAt: '2026-03-01' }, { studioId: 'd', studioName: 'Delta' },
];
const sm = summarize(rows, ['g', 'x', 'm']);
assert.deepEqual(sm.counts, { g: 2, x: 1, m: 0 }); assert.equal(sm.unconnected, 1); assert.deepEqual(sm.sample.g!.map((s) => s.id), ['a', 'b']);
assert.equal(summarize([{ studioId: 'z', studioName: 'Z', crmProviderId: 'gone' }], ['g']).unconnected, 1, 'a connection to an unknown CRM counts as not connected');
const q = { crmProviderId: 'g', q: '', page: 1, sort: 'name', dir: 'asc' } as const;
assert.deepEqual(pageRows(rows, q).rows.map((r) => r.studioId), ['a', 'b']);
assert.deepEqual(pageRows(rows, { ...q, sort: 'connectedAt' }).rows.map((r) => r.studioId), ['b', 'a'], 'sorted by date');
assert.deepEqual(pageRows(rows, { ...q, dir: 'desc' }).rows.map((r) => r.studioId), ['b', 'a']);
assert.deepEqual(pageRows(rows, { ...q, q: 'bra' }).rows.map((r) => r.studioId), ['b'], 'search is case-insensitive');
assert.deepEqual(pageRows(rows, { ...q, crmProviderId: 'none' }).rows.map((r) => r.studioId), ['d'], '"none" = not connected');
const many = Array.from({ length: 60 }, (_, i): ConnRow => ({ studioId: `s${i}`, studioName: `B${String(i).padStart(2, '0')}`, crmProviderId: 'g' }));
assert.equal(pageRows(many, { ...q, page: 3 }).rows.length, 10); assert.equal(pageRows(many, q).total, 60);

// mapPool: never more than `limit` in flight, keeps order, and a failure doesn't stop the rest.
void (async () => {
let live = 0, peak = 0;
const settled = await mapPool(Array.from({ length: 20 }, (_, i) => i), 6, async (i) => {
  live++; peak = Math.max(peak, live);
  await new Promise((r) => setTimeout(r, 5));
  live--;
  if (i === 7) throw new Error('boom');
  return i * 2;
});
assert.equal(peak, 6, 'concurrency limit'); assert.equal(settled.length, 20);
assert.equal(settled[3]!.status === 'fulfilled' && settled[3]!.value, 6); assert.equal(settled[7]!.status, 'rejected');
console.log('crm-data check: OK');
})();
