// Self-check for the Knowledge base rules: `npx tsx "src/app/admin/studios/[studioId]/knowledge-base/logic.check.ts"`.
import assert from 'node:assert';
import {
  ACCEPT, MAX_BYTES, checkFile, convertInterval, extOf, fileKind, friendlyError, hasName, intervalError, intervalFromMinutes, intervalMinutes,
  isImage, isRealUrl, parseMarkdownish, topicValue, wordCount, wordsLabel,
} from './logic';

// ── topics: anything that is not a topic reads as General (the demo's channel ids, a blank, a typo), real topics stay
assert.equal(topicValue('all'), 'all');
assert.equal(topicValue('whatsapp_meta'), 'all');
assert.equal(topicValue('instagram_meta'), 'all');
assert.equal(topicValue(undefined), 'all');
assert.equal(topicValue(''), 'all');
assert.equal(topicValue('yoga'), 'yoga');

// ── files: only types the server reads (no .doc/.ppt/.xls), .json offered, images go to OCR, 20 MB cap, duplicates by name
assert.ok(ACCEPT.includes('.json') && ACCEPT.includes('.webp') && !/\.(doc|ppt|xls)(,|$)/.test(ACCEPT));
assert.equal(checkFile({ name: 'a.pdf', size: 1000 }), null);
assert.equal(checkFile({ name: 'a.JSON', size: 1000 }), null);
assert.match(checkFile({ name: 'a.doc', size: 1000 })!, /isn’t a type we can read/);
assert.equal(checkFile({ name: 'huge.pdf', size: MAX_BYTES + 1 }), 'huge.pdf is larger than 20 MB.');
assert.equal(checkFile({ name: 'edge.pdf', size: MAX_BYTES }), null);
assert.match(checkFile({ name: 'empty.txt', size: 0 })!, /empty/);
assert.equal(extOf('Menu.Autumn.PDF'), 'pdf');
assert.equal(extOf('README'), '');
assert.ok(isImage('menu.PNG') && !isImage('menu.pdf'));
assert.equal(fileKind('a.xlsx'), 'sheet'); assert.equal(fileKind('a.csv'), 'sheet'); assert.equal(fileKind('a.pptx'), 'slides'); assert.equal(fileKind('a.webp'), 'image'); assert.equal(fileKind('a.json'), 'json'); assert.equal(fileKind('a.md'), 'text');
assert.ok(hasName([{ name: 'Menu-autumn-2026.pdf' }], ' menu-AUTUMN-2026.pdf '));
assert.ok(!hasName([{ name: 'a.pdf' }], 'b.pdf'));
assert.ok(isRealUrl('/assets/x.webp') && isRealUrl('https://x.test/a.pdf') && !isRealUrl('#') && !isRealUrl('') && !isRealUrl(undefined));
assert.equal(wordCount(''), 0); assert.equal(wordCount('  '), 0); assert.equal(wordCount('one two\nthree'), 3);
assert.equal(wordsLabel(1), '1 word'); assert.equal(wordsLabel(1234), '1,234 words');

// ── relearn interval: stored in minutes, shown as hours or days; a unit change keeps the same length of time
assert.deepEqual(intervalFromMinutes(1440), { value: '1', unit: 'days' });
assert.deepEqual(intervalFromMinutes(2880), { value: '2', unit: 'days' });
assert.deepEqual(intervalFromMinutes(240), { value: '4', unit: 'hours' });
assert.deepEqual(intervalFromMinutes(90), { value: '1.5', unit: 'hours' });
assert.deepEqual(intervalFromMinutes(30), { value: '0.5', unit: 'hours' });
assert.equal(intervalMinutes('4', 'hours'), 240);
assert.equal(intervalMinutes('1.5', 'hours'), 90);
assert.equal(intervalMinutes('2', 'days'), 2880);
assert.equal(intervalMinutes('', 'hours'), null);
assert.equal(intervalMinutes('abc', 'hours'), null);
assert.equal(convertInterval('48', 'hours', 'days'), '2');
assert.equal(convertInterval('2', 'days', 'hours'), '48');
assert.equal(intervalMinutes(convertInterval('4', 'hours', 'days'), 'days'), 240, '4 hours survives a round trip through days');
assert.equal(intervalMinutes(convertInterval('1.5', 'hours', 'days'), 'days'), 90);
assert.equal(convertInterval('', 'hours', 'days'), '', 'a blank stays blank');
assert.equal(convertInterval('x', 'hours', 'days'), 'x');
assert.equal(intervalError('', 'hours'), 'Enter how long to wait.', 'blank is not allowed');
assert.equal(intervalError('abc', 'hours'), 'Enter a number.');
assert.equal(intervalError('0', 'hours'), 'Use between 30 minutes and 30 days.');
assert.equal(intervalError('0.4', 'hours'), 'Use between 30 minutes and 30 days.', '24 minutes is under the minimum');
assert.equal(intervalError('0.5', 'hours'), null, '30 minutes is the minimum');
assert.equal(intervalError('720', 'hours'), null, '30 days is the maximum');
assert.equal(intervalError('721', 'hours'), 'Use between 30 minutes and 30 days.');
assert.equal(intervalError('30', 'days'), null);
assert.equal(intervalError('31', 'days'), 'Use between 30 minutes and 30 days.');
assert.equal(intervalError('-1', 'days'), 'Use between 30 minutes and 30 days.');

// ── errors: plain words, never "HTTP 500"
assert.equal(friendlyError('HTTP 500'), 'Something went wrong on our side. Try again.');
assert.equal(friendlyError(new Error('API /api/v1/x: 403')), 'You don’t have permission to do this.');
assert.equal(friendlyError('HTTP 401'), 'Your session has expired. Sign in again.');
assert.equal(friendlyError(new Error('fetch failed')), 'Couldn’t reach the server. Check your connection and try again.');
assert.equal(friendlyError('Enter an answer first.'), 'Enter an answer first.', 'a real message passes through');
assert.equal(friendlyError(undefined), 'Something went wrong. Try again.');
assert.equal(friendlyError(''), 'Something went wrong. Try again.');

// ── Test chat tables
const reply = 'Here is the menu:\n\n| Item | Price |\n|---|---|\n| Espresso | $3.50 |\n| Flat white | $4.50 |\n\nAnything else?';
assert.deepEqual(parseMarkdownish(reply), [
  { kind: 'text', content: 'Here is the menu:' },
  { kind: 'table', headers: ['Item', 'Price'], rows: [['Espresso', '$3.50'], ['Flat white', '$4.50']] },
  { kind: 'text', content: 'Anything else?' },
]);
assert.deepEqual(parseMarkdownish('Just text | with a pipe'), [{ kind: 'text', content: 'Just text | with a pipe' }]);
assert.deepEqual(parseMarkdownish(''), []);

console.log('knowledge-base logic.check.ts: ok');
