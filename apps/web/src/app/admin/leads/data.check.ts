// Self-check for the Leads page logic: `npx tsx src/app/admin/leads/data.check.ts`.
import assert from 'node:assert';
import type { Lead } from '@/lib/types';
import { apiQuery, attentionPatch, attentionQuery, attentionSupported, flagsOf, fmtDate, globalQuery, humanizeSource, isFiltering, isGlobalFiltering, journeyStep, leadsToCsv, memberRate, parseFilters, parseGlobalFilters, riverPatch, sourceRange, statsMatchList, topSources } from './data';

// filters: valid values stay, junk is dropped, and an unfiltered URL is not "filtering"
const f = parseFilters({ statuses: 'new,bogus,contacted,new', maxAttempts: '3', status: 'member', duration: '7d', studioId: 'studio-1', needsManualFollowup: 'true', search: '  zoë ' });
assert.deepEqual(f.statuses, ['new', 'contacted']); assert.equal(f.maxAttempts, 3); assert.equal(f.status, 'member'); assert.equal(f.needs, true); assert.equal(f.search, 'zoë');
assert.equal(apiQuery(f).toString(), 'status=member&statuses=new%2Ccontacted&maxAttempts=3&studioId=studio-1&duration=7d&needsManualFollowup=true&search=zo%C3%AB');
assert.equal(apiQuery(f, false).has('statuses'), false, 'stats call leaves status filters out');
assert.equal(isFiltering(parseFilters({})), false);
assert.equal(parseFilters({ maxAttempts: 'x', status: 'nope', duration: '99d' }).maxAttempts, undefined);
// custom period needs both dates with start ≤ end; a backwards range is dropped
assert.equal(parseFilters({ duration: 'custom', startDate: '2026-11-01', endDate: '2026-11-24' }).duration, 'custom');
assert.equal(parseFilters({ duration: 'custom', startDate: '2026-11-24', endDate: '2026-11-01' }).duration, '');
assert.equal(parseFilters({ duration: 'custom', startDate: '2026-02-31', endDate: '2026-03-02' }).duration, '');
assert.equal(parseFilters({ startDate: '2026-11-01', endDate: '2026-11-02' }).duration, 'custom', 'dates alone mean a custom period');

// sources
assert.deepEqual(['google-ads', 'walk-in', 'instagram', 'tiktok', 'email_newsletter', 'REFERRAL', ''].map(humanizeSource), ['Google Ads', 'Walk-in', 'Instagram', 'TikTok', 'Email Newsletter', 'Referral', '']);

// flags: reminder shows only when due within 24h; overdue is marked
const now = Date.parse('2026-11-24T12:00:00Z');
const lead = (o: Partial<Lead>) => ({ status: 'new', contactAttempts: 0, ...o }) as Lead;
assert.deepEqual(flagsOf(lead({ reminderAt: '2026-11-27T12:00:00Z' }), now), [], 'a later reminder shows nothing');
assert.deepEqual(flagsOf(lead({ reminderAt: '2026-11-25T08:00:00Z' }), now).map((x) => [x.key, !!x.overdue]), [['reminder', false]]);
assert.deepEqual(flagsOf(lead({ hotLead: true, needsManualFollowup: true, reminderAt: '2026-11-20T08:00:00Z', dndEnabled: true }), now).map((x) => x.key + (x.overdue ? '!' : '')), ['hot', 'person', 'reminder!', 'dnd']);

// dates: year only when it isn't this year; bad dates → —
assert.equal(fmtDate('2026-11-24T14:32:00', true, new Date('2026-11-25T00:00:00')), '24 Nov, 14:32');
assert.equal(fmtDate('2025-03-02T09:05:00', true, new Date('2026-11-25T00:00:00')), '2 Mar 2025, 09:05');
assert.equal(fmtDate('nope'), '—'); assert.equal(fmtDate(undefined), '—');

// csv: quoting and a missing contact
const csv = leadsToCsv([lead({ name: 'Zoë "ZÅ", Øberg', studioName: 'Northwind Dental', email: '', phone: '+1 555 0142', source: 'google-ads', status: 'trial_booked', hotLead: true, createdAt: '2026-11-24T14:32:00Z', updatedAt: '2026-11-24T15:00:00Z' })]).split('\n');
assert.equal(csv.length, 2); assert.ok(csv[1]!.startsWith('"Zoë ""ZÅ"", Øberg",Northwind Dental,,+1 555 0142,,Google Ads,Trial booked,0,Yes,No,,No,2026-11-24T14:32:00.000Z'));
// ── Overview ──
const g = parseGlobalFilters({ hotLead: 'true', reminderDue: 'true', needsManualFollowup: 'true', status: 'new', studioId: 'studio-1' });
assert.equal(globalQuery(g).toString(), 'status=new&studioId=studio-1&needsManualFollowup=true&hotLead=true&reminderDue=true');
assert.equal(isGlobalFiltering(parseGlobalFilters({ hotLead: 'true' })), true); assert.equal(isGlobalFiltering(parseGlobalFilters({ lead: 'x' })), false, 'an open quick look is not a filter');
assert.equal(apiQuery(g).has('hotLead'), false, 'the business page’s query is unchanged');
assert.deepEqual(attentionPatch('hotLead', false), { hotLead: 'true', needsManualFollowup: null, reminderDue: null }, 'one attention row at a time');
assert.deepEqual(attentionPatch('reminderDue', true), { hotLead: null, needsManualFollowup: null, reminderDue: null });
assert.equal(attentionQuery(g, 'hotLead').toString(), 'status=new&studioId=studio-1&hotLead=true', 'each row counts with only its own flag');
assert.deepEqual((['new', 'contacted', 'trial_booked', 'member', 'paused', 'dropped'] as const).map(journeyStep), [1, 2, 3, 4, 0, 0]);
assert.deepEqual([memberRate(37, 191), memberRate(3, 40), memberRate(1, 3), memberRate(0, 5), memberRate(0, 0)], ['19%', '7.5%', '33%', '0%', null]);
const none = parseFilters({}), one = parseFilters({ status: 'new' }), two = parseFilters({ statuses: 'new,contacted' });
assert.deepEqual(riverPatch(none, 'new'), { status: 'new', statuses: null });
assert.deepEqual(riverPatch(one, 'new'), { status: null }, 'pressing the selected stage clears it');
assert.deepEqual(riverPatch(one, ''), { status: null, statuses: null });
assert.deepEqual(riverPatch(two, 'new'), { statuses: 'contacted' }, 'takes one of the dashboard’s statuses off');
assert.deepEqual(riverPatch(two, 'member'), { status: 'member', statuses: null });
const counts = { all: 10, new: 4, contacted: 3, member: 3 };
assert.equal(statsMatchList(counts, none, 10), true); assert.equal(statsMatchList(counts, none, 6), false, 'the stats ignored a filter');
assert.equal(statsMatchList(counts, one, 4), true); assert.equal(statsMatchList(counts, two, 7), true); assert.equal(statsMatchList(counts, parseFilters({ status: 'member', statuses: 'new' }), 0), true);
const flagged = lead({ hotLead: true, needsManualFollowup: true, reminderAt: '2026-11-20T08:00:00Z' });
assert.equal(attentionSupported('hot', 9, 191, flagged, now), true);
assert.equal(attentionSupported('hot', 191, 191, flagged, now), false, 'every lead "matches": the filter was ignored');
assert.equal(attentionSupported('person', 5, 191, lead({}), now), false, 'the sample lacks the flag');
assert.equal(attentionSupported('due', 1, 1, flagged, now), true, 'a one-lead search that matches is fine');
assert.equal(attentionSupported('due', 0, 191, undefined, now), true, 'a real zero');
const today = new Date(2026, 10, 25, 23, 30);
assert.deepEqual(sourceRange(parseFilters({}), today), { from: '2000-01-01', to: '2026-11-25' });
assert.deepEqual(sourceRange(parseFilters({ duration: '7d' }), today), { from: '2026-11-19', to: '2026-11-25' });
assert.deepEqual(sourceRange(parseFilters({ duration: '1d' }), today), { from: '2026-11-25', to: '2026-11-25' });
assert.deepEqual(sourceRange(parseFilters({ duration: 'custom', startDate: '2026-10-01', endDate: '2026-10-31' }), today), { from: '2026-10-01', to: '2026-10-31' });
const ts = topSources([{ source: 'a', count: 1 }, { source: 'b', count: 9 }, { source: '', count: 50 }, { source: 'c', count: 0 }, ...['d', 'e', 'f', 'g'].map((x) => ({ source: x, count: 2 }))]);
assert.deepEqual([ts.top.map((r) => r.source).join(''), ts.more, ts.max], ['bdefg', 1, 9]);
console.log('leads data: OK');
