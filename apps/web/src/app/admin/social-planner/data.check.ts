// Run: npx tsx src/app/admin/social-planner/data.check.ts
import assert from 'node:assert';
import { normalizeDraft, applyFilters, dayName, isEditable, isFiltered, layout, narrow, orderPosts, parseFilters, parsePosts, statusCounts, statusText, story, summaryText, toPost, type Post } from './data';

const NOW = new Date(2026, 10, 25, 12, 0, 0); // Wed 25 Nov 2026, local noon
const at = (day: number, h = 9, m = 0) => new Date(2026, 10, 25 + day, h, m).toISOString();
const p = (id: string, o: Partial<Post>): Post => ({ id, studioId: 's1', campaign: '', platform: 'Instagram', copy: '', status: 'scheduled', scheduledAt: at(0), ...o });

// toPost / parsePosts
assert.equal(toPost({ id: 'a', platform: 'Instagram', status: 'draft', copy: 'x', scheduledAt: at(0), campaign: 'General Promo' })!.campaign, '', '"General Promo" means no campaign');
assert.equal(toPost({ id: 'a', platform: 'MySpace', status: 'draft' }), null, 'unknown platform is dropped');
assert.equal(toPost({ platform: 'Instagram', status: 'draft' }), null, 'no id is dropped');
assert.equal(parsePosts({ error: 'x' }), null, 'a non-list is an error, not "no posts"');
assert.deepEqual(parsePosts([{ id: 'a', platform: 'X (Twitter)', status: 'failed' }, { nope: 1 }])!.map((x) => x.id), ['a']);

// labels
assert.equal(statusText(p('g', { platform: 'Google Ads', status: 'published', deliveryMode: 'mock' })), 'Published (test)');
assert.equal(statusText(p('g', { platform: 'Google Ads', status: 'published', deliveryMode: 'live' })), 'Published');
assert.equal(statusText(p('i', { status: 'published', deliveryMode: 'mock' })), 'Published', 'only Google Ads gets "(test)"');
assert.ok(isEditable(p('a', { status: 'scheduled' })) && isEditable(p('a', { status: 'draft' })) && !isEditable(p('a', { status: 'failed' })) && !isEditable(p('a', { status: 'published' })));
assert.equal(story(p('s', { status: 'published', campaignShareUrl: 'https://x' })), 'due');
assert.equal(story(p('s', { status: 'published', campaignShareUrl: 'https://x', storyLinkPostedAt: at(-1) })), 'done');
assert.equal(story(p('s', { status: 'published' })), null, 'no link, no reminder');
assert.equal(story(p('s', { status: 'scheduled', campaignShareUrl: 'https://x' })), null, 'not published yet');
assert.equal(story(p('s', { platform: 'Facebook', status: 'published', campaignShareUrl: 'https://x' })), null, 'Instagram only');

// filters
const list = [
  p('a', { copy: 'Weekend brunch is back', campaign: 'Brunch', scheduledAt: at(0, 9) }),
  p('b', { studioId: 's2', platform: 'Facebook', status: 'published', copy: 'Coffee club', scheduledAt: at(0, 12, 30) }),
  p('c', { platform: 'Google Ads', status: 'failed', scheduledAt: at(0, 15) }),
  p('d', { status: 'draft', scheduledAt: at(7) }),
];
assert.deepEqual(parseFilters({ status: 'nope', platform: 'x' }), { status: 'all', business: '', platform: 'X (Twitter)', q: '' });
assert.equal(isFiltered(parseFilters({})), false); assert.equal(isFiltered(parseFilters({ q: ' ' })), false); assert.equal(isFiltered(parseFilters({ platform: 'facebook' })), true);
assert.deepEqual(applyFilters(list, parseFilters({ q: 'BRUNCH' })).map((x) => x.id), ['a'], 'search: copy (case-insensitive)');
assert.deepEqual(narrow(list, { business: '', platform: '', q: 'brunch' }).map((x) => x.id), ['a'], 'search: campaign name too');
assert.deepEqual(applyFilters(list, parseFilters({ business: 's2' })).map((x) => x.id), ['b']);
assert.deepEqual(applyFilters(list, parseFilters({ platform: 'google-ads', status: 'failed' })).map((x) => x.id), ['c']);
assert.deepEqual(statusCounts(list, { business: '', platform: '', q: '' }), { all: 4, scheduled: 1, draft: 1, published: 1, failed: 1 });
assert.equal(statusCounts(list, { business: 's2', platform: '', q: '' }).all, 1, 'tab counts follow the other filters');

// summary
assert.equal(summaryText(list, list, false), '4 posts across 2 businesses · 1 scheduled · 1 failed');
assert.equal(summaryText(list.filter((x) => x.status !== 'failed'), [], false), '3 posts across 2 businesses · 1 scheduled', 'failed hidden at 0');
assert.equal(summaryText(list, [list[0]!], true), '1 post matches'); assert.equal(summaryText(list, list, true), '4 posts match');

// order: upcoming asc, earlier newest-first, drafts, no date
const mixed = [p('late', { scheduledAt: at(3) }), p('draft', { status: 'draft', scheduledAt: at(1) }), p('old1', { status: 'published', scheduledAt: at(-5) }), p('today', { scheduledAt: at(0, 9) }), p('old2', { status: 'published', scheduledAt: at(-2) }), p('nodate', { scheduledAt: 'garbage' }), p('early', { scheduledAt: at(0, 8) })];
assert.deepEqual(orderPosts(mixed, NOW).map((x) => x.id), ['early', 'today', 'late', 'old2', 'old1', 'draft', 'nodate']);

// labels + dividers
assert.equal(dayName(new Date(2026, 10, 28), NOW), 'Sat 28 Nov'); assert.equal(dayName(new Date(2027, 0, 4), NOW), 'Mon 4 Jan 2027', 'year added when it is not this year');
const items = layout(orderPosts(mixed, NOW), NOW).map((i) => (i.kind === 'post' ? i.post.id : i.label));
assert.deepEqual(items, ['Today · Wed 25 Nov', 'early', 'today', 'Sat 28 Nov', 'late', 'Earlier', 'Mon 23 Nov', 'old2', 'Fri 20 Nov', 'old1', 'Drafts', 'draft', 'No date', 'nodate']);
assert.equal(layout([p('t', { scheduledAt: at(1) })], NOW)[0]!.kind === 'label' && (layout([p('t', { scheduledAt: at(1) })], NOW)[0] as { label: string }).label, 'Tomorrow · Thu 26 Nov');
// a group that continues onto the next page repeats its label (and "Earlier")
const ordered = orderPosts(mixed, NOW);
assert.deepEqual(layout(ordered.slice(4, 5), NOW).map((i) => (i.kind === 'post' ? i.post.id : i.label)), ['Earlier', 'Fri 20 Nov', 'old1']);
assert.deepEqual(layout(ordered.slice(1, 3), NOW).map((i) => (i.kind === 'post' ? i.post.id : i.label)), ['Today · Wed 25 Nov', 'today', 'Sat 28 Nov', 'late']);

// the rescued draft: new shape, the old planner's shape, and junk
assert.equal(normalizeDraft(null), null); assert.equal(normalizeDraft('x'), null); assert.equal(normalizeDraft({ copy: '  ' }), null, 'empty copy: nothing to rescue');
assert.deepEqual(normalizeDraft({ businessId: 'b', campaign: 'Brunch', platform: 'Facebook', copy: 'Hi', mediaUrl: 'u', mediaName: 'n', date: '2026-11-28', time: '09:00', editingId: 'p1' }), { businessId: 'b', campaign: 'Brunch', platform: 'Facebook', copy: 'Hi', mediaUrl: 'u', mediaName: 'n', date: '2026-11-28', time: '09:00', editingId: 'p1' });
const legacy = normalizeDraft({ newPostContent: 'Old draft', newPostDate: '2026-11-28', newPostTime: '10:00', newPostCampaign: 'General Promo', newPostPlatform: 'X (Twitter)', mediaUrl: '', mediaName: '', editingPostId: 'old-post' })!;
assert.equal(legacy.businessId, '', 'the old shape had no business: the user picks one'); assert.equal(legacy.editingId, null, 'and it restores as a new post'); assert.equal(legacy.campaign, ''); assert.equal(legacy.platform, 'X (Twitter)'); assert.equal(legacy.time, '10:00');
assert.equal(normalizeDraft({ copy: 'x', platform: 'MySpace' })!.platform, 'Instagram', 'unknown platform falls back');
console.log('social planner data check: OK');
