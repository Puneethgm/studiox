// Self-check for Plans & pricing: `npx tsx src/app/admin/settings/plans/logic.check.ts`
import assert from 'node:assert/strict';
import {
  NAME_ERROR, PRICE_ERROR, changesBetween, cycleOptions, moveItem, newDraft, perText, previousPrice, priceOk, priceText, setPopular, toDraft, toPlan, validate,
} from './logic';

const grow = toDraft({ name: 'Grow', price: 99, cycle: 'monthly', description: 'For growing teams.', features: ['A', 'A'], highlight: true, stripeId: 'x' }, 'p1');
const starter = toDraft({ name: 'Starter', price: 49, cycle: 'Monthly', features: ['B'] }, 'p0');
const saved = [starter, grow];

// Round trip: unknown fields stay, duplicate features are allowed and keep separate ids.
assert.equal(toPlan(grow).stripeId, 'x');
assert.deepEqual(toPlan(grow).features, ['A', 'A']);
assert.notEqual(grow.features[0]!.id, grow.features[1]!.id);

// Prices: up to two decimals, shown with decimals only when present.
for (const ok of ['0', '49', '49.5', '49.50', ' 12 ']) assert.ok(priceOk(ok), ok);
for (const bad of ['', '-1', '49.505', '1,000', 'abc', '.5', '49.']) assert.ok(!priceOk(bad), bad);
assert.deepEqual([priceText('49'), priceText('49.5'), priceText('99.00'), priceText('1200'), priceText('4x')], ['$49', '$49.50', '$99', '$1,200', '$—']);
assert.deepEqual([perText('monthly'), perText('Yearly'), perText('one_time'), perText('weekly')], ['/month', '/year', 'one time', '/weekly']);
assert.equal(toPlan({ ...grow, price: '49.50' }).price, 49.5);

// Validation: names required and unique (any case); only plans with a problem are listed.
assert.deepEqual(validate(saved), {});
assert.deepEqual(validate([starter, { ...grow, name: ' starter ' }]), { p0: { name: NAME_ERROR }, p1: { name: NAME_ERROR } });
assert.deepEqual(validate([{ ...grow, name: '  ', price: '9.999' }]), { p1: { name: NAME_ERROR, price: PRICE_ERROR } });

// Changes: edits, additions and removals count; "99.00" and a trailing space don't.
assert.equal(changesBetween(saved, saved).count, 0);
assert.equal(changesBetween(saved, [starter, { ...grow, price: '99.00', name: 'Grow ' }]).count, 0);
const edited = changesBetween(saved, [starter, { ...grow, price: '109' }]);
assert.deepEqual([edited.count, [...edited.edited]], [1, ['p1']]);
assert.equal(changesBetween(saved, [grow]).count, 1, 'a removed plan');
assert.equal(changesBetween(saved, [...saved, newDraft('n1')]).count, 1, 'an added plan');
assert.equal(changesBetween(saved, [starter, { ...grow, features: [...grow.features].reverse() }]).count, 0, 'swapping two identical features changes nothing');

assert.equal(previousPrice(grow, { ...grow, price: '109' }), '$99');
assert.equal(previousPrice(grow, { ...grow, price: '99.0' }), null);
assert.equal(previousPrice(grow, { ...grow, price: '' }), '$99');
assert.equal(previousPrice(undefined, newDraft('n1')), null);

// Most popular: one at most; turning it on moves it, off leaves none.
assert.deepEqual(setPopular(saved, 'p0', true).map((d) => d.highlight), [true, false]);
assert.deepEqual(setPopular(saved, 'p1', false).map((d) => d.highlight), [false, false]);
assert.deepEqual(setPopular(saved, 'p0', false).map((d) => d.highlight), [false, true], 'turning off an unhighlighted plan changes nothing');

assert.deepEqual(toPlan(newDraft('n1')), { name: 'New plan', price: 0, cycle: 'monthly', description: '', features: [], highlight: false });
assert.deepEqual(cycleOptions('monthly'), [['monthly', 'Monthly'], ['yearly', 'Yearly']]);
assert.deepEqual(cycleOptions('Monthly'), [['Monthly', 'Monthly'], ['yearly', 'Yearly']]);
assert.deepEqual(cycleOptions('one-time')[2], ['one-time', 'one-time']);

assert.deepEqual(moveItem([1, 2, 3], 0, 2), [2, 3, 1]);
assert.deepEqual(moveItem([1, 2, 3], 2, 0), [3, 1, 2]);
assert.deepEqual(moveItem([1, 2, 3], 1, 5), [1, 2, 3]);

console.log('settings plans logic ok');
