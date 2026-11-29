// Self-check: `npx tsx src/app/trial-details/_payment/logic.check.ts`.
import assert from 'node:assert';
import type { PageBlock } from '../../../lib/types';
import { defaultTrialPageBlocks } from '../../../lib/trialPageDefaults';
import { detailErrors, httpsUrl, MESSAGES, pageTitle, pushDown, readingOrder, trialAmount, withSafetyNet } from './logic';

// Tab titles per mode.
assert.equal(pageTitle('trial', 'Harbour Café'), 'Pay for your trial · Harbour Café');
assert.equal(pageTitle('signup', 'Harbour Café'), 'Pay for your trial · Harbour Café');
assert.equal(pageTitle('plan', 'Harbour Café', 'Coffee subscription'), 'Coffee subscription · Harbour Café');
assert.equal(pageTitle('preview', 'Harbour Café'), 'Preview · Harbour Café');
assert.equal(pageTitle('trial'), 'Pay for your trial', 'no business known');

assert.deepEqual(detailErrors(' ', 'nope'), { name: MESSAGES.name, email: MESSAGES.email });
assert.deepEqual(detailErrors('Maya', ' maya@example.com '), {});

assert.equal(trialAmount(1500), 1500);
assert.equal(trialAmount(0), 2500);
assert.equal(trialAmount(undefined), 2500);

assert.equal(httpsUrl('https://pay.stripe.com/receipts/x'), 'https://pay.stripe.com/receipts/x');
assert.equal(httpsUrl('javascript:alert(1)'), undefined);
assert.equal(httpsUrl('http://example.com'), undefined);
assert.equal(httpsUrl(undefined), undefined);

const block = (id: string, type: PageBlock['type'], y: number, height: number, x = 20): PageBlock => ({ id, type, x, y, width: 100, height, zIndex: 1, content: {} });
assert.deepEqual(readingOrder([block('c', 'text', 50, 10), block('b', 'text', 0, 10, 200), block('a', 'text', 0, 10, 20)]).map((b) => b.id), ['a', 'b', 'c']);

// The default page needs nothing added, and reads top to bottom in order.
const d = defaultTrialPageBlocks('#2F5D50');
assert.deepEqual(withSafetyNet(d, 'trial', '#2F5D50').added, []);
assert.deepEqual(readingOrder(d).map((b) => b.type), ['text', 'text', 'name_field', 'email_field', 'gender_field', 'dob_field', 'amount_display', 'card_fields', 'pay_button']);
for (let i = 1; i < d.length; i++) assert.ok(d[i]!.y >= d[i - 1]!.y + d[i - 1]!.height, `default blocks don’t overlap at ${d[i]!.id}`);

// Deleted required blocks come back after the last block, in order; preview is left as saved.
const only = [block('h', 'text', 20, 40), block('e', 'email_field', 80, 62)];
const net = withSafetyNet(only, 'plan', '#2F5D50');
assert.deepEqual(net.added, ['name_field', 'card_fields', 'pay_button']);
assert.deepEqual(net.blocks.slice(2).map((b) => [b.type, b.y >= 142]), [['name_field', true], ['card_fields', true], ['pay_button', true]]);
assert.ok(net.blocks[3]!.y >= net.blocks[2]!.y + net.blocks[2]!.height, 'added blocks don’t overlap');
assert.equal((net.blocks[4]!.content as { color: string }).color, '#2f5d50', 'in the business’s colour');
assert.deepEqual(withSafetyNet(only, 'preview', '#2F5D50'), { blocks: only, added: [] });
assert.deepEqual(withSafetyNet([], 'signup', '').added, ['name_field', 'email_field', 'card_fields', 'pay_button']);

// A block that needs more room pushes everything below it, once.
const page = [block('t1', 'text', 0, 40), block('t2', 'text', 0, 40, 200), block('beside', 'image', 20, 100), block('f', 'name_field', 60, 60), block('p', 'pay_button', 700, 50)];
let r = pushDown(page, {});
assert.deepEqual([r.tops.f, r.tops.p, r.height], [60, 700, 790]);
r = pushDown(page, { t1: 20, t2: 30 });
assert.deepEqual([r.tops.t2, r.tops.beside, r.tops.f, r.tops.p], [0, 20, 90, 730], 'side by side: the larger growth; a block that starts above the bottom stays');
r = pushDown(page, { t1: 20, f: 18 });
assert.deepEqual([r.tops.f, r.tops.p, r.height], [80, 738, 828], 'stacked growth adds up');
assert.equal(pushDown([block('x', 'text', 0, 20)], {}).height, 640, 'never shorter than the builder’s canvas');
console.log('payment logic: ok');
