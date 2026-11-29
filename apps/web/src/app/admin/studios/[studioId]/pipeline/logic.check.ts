// Run: npx tsx "src/app/admin/studios/[studioId]/pipeline/logic.check.ts"
import assert from 'node:assert/strict';
import type { Lead, LeadStatus } from '@/lib/types';
import { OP_GRACE_MS, STAGES, applyOps, bulkMessage, cardFlags, coldMatches, firstNote, leadsHref, namesLine, ownerInitials, pendingOps, reflected, summaryLine, type Board, type Op } from './logic';

const lead = (id: string, status: LeadStatus, over: Partial<Lead> = {}) => ({ id, status, name: `Lead ${id}`, email: `${id}@x.com`, phone: '1', createdAt: '2026-11-01T00:00:00Z', ...over }) as Lead;
const zero = () => Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<LeadStatus, number>;
const board = (list: Lead[], totals: Partial<Record<LeadStatus, number>> = {}): Board => {
  const columns = Object.fromEntries(STAGES.map((s) => [s, list.filter((l) => l.status === s)])) as Board['columns'];
  const counts = { ...zero(), ...Object.fromEntries(STAGES.map((s) => [s, columns[s].length])), ...totals } as Record<LeadStatus, number>;
  return { columns, totals: counts, stats: { ...counts }, total: STAGES.reduce((n, s) => n + counts[s], 0) };
};

const a = lead('a', 'new'), b = lead('b', 'new'), c = lead('c', 'member');
const server = board([a, b, c], { new: 22 });

// A move still saving: the card sits on top of the new column and both counts move at once.
const move: Op = { kind: 'move', lead: a, to: 'contacted' };
let view = applyOps(server, [move]);
assert.deepEqual(view.columns.contacted.map((l) => [l.id, l.status]), [['a', 'contacted']]);
assert.deepEqual([view.totals.new, view.totals.contacted, view.stats.new, view.total], [21, 1, 21, server.total]);
assert.equal(reflected(server, move), false);
// Rolling back is just dropping the change.
assert.deepEqual(applyOps(server, []).totals, server.totals);

// A stale list keeps the card where the person put it; once the list shows it, the change is dropped and nothing is counted twice.
const caughtUp = board([{ ...a, status: 'contacted' }, b, c], { new: 21 });
assert.equal(reflected(caughtUp, move), true);
assert.deepEqual(applyOps(caughtUp, [move]).totals, caughtUp.totals);
assert.deepEqual(pendingOps(caughtUp, [{ ...move, saved: 1000 }], 2000), []);
assert.equal(pendingOps(server, [{ ...move, saved: 1000 }], 2000).length, 1, 'saved but not shown yet: kept');
assert.equal(pendingOps(server, [{ ...move, saved: 1000 }], 1000 + OP_GRACE_MS).length, 0, 'after the grace period the server wins');
assert.equal(pendingOps(caughtUp, [move], 2000).length, 1, 'never dropped while still saving');

// Moved twice while the list only shows the first move: it still moves on from where the list has it.
const onward: Op = { kind: 'move', lead: a, to: 'member' };
view = applyOps(caughtUp, [onward]);
assert.deepEqual([view.columns.contacted.length, view.columns.member.map((l) => l.id), view.totals.member], [0, ['a', 'c'], 2]);
// A list that no longer shows the card anywhere (past a column's cap) already counts it where it went.
assert.deepEqual(applyOps(board([b, c], { new: 21, contacted: 40 }), [move]).totals.contacted, 40);

// Add and delete.
const n = lead('n', 'new', { name: 'Jane Doe' });
view = applyOps(server, [{ kind: 'add', lead: n }]);
assert.deepEqual([view.columns.new[0]!.id, view.totals.new, view.total], ['n', 23, server.total + 1]);
view = applyOps(server, [{ kind: 'add', lead: n }], 'zzz');
assert.deepEqual([view.columns.new.some((l) => l.id === 'n'), view.totals.new, view.total], [false, 22, server.total], 'a new lead the search hides waits for the next read');
const addThenMove: Op[] = [{ kind: 'add', lead: n, saved: 1000 }, { kind: 'move', lead: n, to: 'member', saved: 1500 }];
assert.deepEqual(applyOps(server, addThenMove).columns.member.map((l) => l.id), ['n', 'c']);
assert.equal(pendingOps(server, addThenMove, 2000).length, 2, 'the move waits with the add it depends on');
view = applyOps(server, [{ kind: 'delete', lead: c }]);
assert.deepEqual([view.columns.member.length, view.totals.member, view.total], [0, 0, server.total - 1]);

assert.equal(summaryLine(board([], { new: 20, contacted: 17, trial_booked: 12, member: 13, paused: 5, dropped: 6 }), ''), '73 leads · 54 active · 18% became members');
assert.equal(summaryLine(board([], { new: 1 }), ' brunch '), '1 lead matches “brunch”');
assert.equal(summaryLine(board([]), ''), '0 leads · 0 active · 0% became members');
assert.equal(leadsHref('s1', 'new', ''), '/admin/studios/s1/leads?statuses=new');
assert.equal(leadsHref('s1', 'trial_booked', 'a & b'), '/admin/studios/s1/leads?statuses=trial_booked&search=a+%26+b');
assert.deepEqual([ownerInitials('Marta'), ownerInitials('marta rossi li'), ownerInitials('李明')], ['M', 'MR', '李']);
assert.equal(firstNote('\n  Prefers email.\nSecond line'), 'Prefers email.');
const NOW = Date.parse('2026-11-25T12:00:00Z');
const flags = cardFlags({ hotLead: true, needsManualFollowup: false, reminderAt: '2026-11-25T11:00:00Z' }, () => '25 Nov', NOW);
assert.deepEqual(flags.map((f) => f.tip), ['Hot lead', 'Reminder due 25 Nov']);
assert.deepEqual(cardFlags({ hotLead: false, needsManualFollowup: false, reminderAt: '2026-11-26T11:00:00Z' }, String, NOW), [], 'a reminder still ahead is not "due"');
assert.equal(coldMatches({ name: 'Ravi Kumar', phone: '+65 9123' }, '9123'), true);
assert.equal(coldMatches({ name: 'Ravi Kumar', phone: '+65 9123' }, 'ravi@'), false);
assert.equal(namesLine(['李明', 'Nguyễn', 'Unknown']), '李明, Nguyễn and 1 more');
assert.equal(namesLine(['A', 'B']), 'A and B');
assert.equal(bulkMessage(3, 0, 'Member'), 'Moved 3 leads to Member');
assert.equal(bulkMessage(2, 1, 'Member'), 'Moved 2 of 3. 1 failed.');
console.log('pipeline logic check: OK');
