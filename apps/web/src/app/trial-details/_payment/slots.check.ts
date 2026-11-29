// Self-check: `npx tsx src/app/trial-details/_payment/slots.check.ts` (the result doesn't depend on this machine's zone).
import assert from 'node:assert';
import { dayLabel, normalizeSlots, slotDays, zoneName } from './slots';

// Both shapes seen in the repo; bad entries are dropped.
const array = [{ day: 'Thursday', times: ['09:30', '9:00', '09:30', '7pm', '25:00'] }, { day: 'Funday', times: ['10:00'] }, { day: 'Friday', times: [] }];
assert.deepEqual(normalizeSlots(array), { Thursday: ['09:00', '09:30'] });
assert.deepEqual(normalizeSlots({ sunday: ['10:00'], Monday: 'x' }), { Sunday: ['10:00'] });
assert.deepEqual(normalizeSlots(undefined), {});
assert.deepEqual(normalizeSlots('Monday'), {});

// 2026-11-25 is a Wednesday. 23:30 UTC is already Thursday 07:30 in Singapore.
const now = new Date('2026-11-25T23:30:00Z');
const weekly = { Thursday: ['07:00', '09:00'], Saturday: ['10:30'], Sunday: ['10:00'] };
const sg = slotDays(weekly, 'Asia/Singapore', now);
assert.equal(sg.length, 14, 'fourteen days that have a time');
assert.deepEqual(sg[0], { date: '2026-11-26', weekday: 'Thu', day: 26, month: 'Nov', times: ['09:00'] }, 'today there, past times hidden');
assert.deepEqual(sg.slice(1, 3).map(dayLabel), ['Sat 28 Nov', 'Sun 29 Nov'], 'Sundays are shown');
assert.deepEqual(sg[3]!.times, ['07:00', '09:00'], 'later days keep every time');
assert.equal(sg[3]!.month, 'Dec');
// The same instant is still Wednesday in New York, so Thursday is whole.
assert.deepEqual(slotDays(weekly, 'America/New_York', now)[0]!.times, ['07:00', '09:00']);
// When today has nothing left, it isn't offered.
assert.equal(slotDays({ Wednesday: ['09:00'] }, 'Etc/UTC', new Date('2026-11-25T12:00:00Z'))[0]!.date, '2026-12-02');
assert.deepEqual(slotDays({}, 'Asia/Singapore', now), []);

assert.equal(zoneName('Asia/Singapore', '2026-11-28'), 'Singapore time (GMT+8)');
assert.equal(zoneName('America/New_York', '2026-11-28'), 'Eastern time (GMT-5)');
assert.equal(zoneName('America/New_York', '2026-07-04'), 'Eastern time (GMT-4)', 'the offset on the day itself');
console.log('payment slots: ok');
