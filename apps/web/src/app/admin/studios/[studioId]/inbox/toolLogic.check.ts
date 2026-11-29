// Run: npx tsx "src/app/admin/studios/[studioId]/inbox/toolLogic.check.ts"
import assert from 'node:assert/strict';
import type { InboxConversation } from './model';
import {
  REPLY_CHANNELS, destinationText, errorText, isTicked, jobState, jobSummary, jobTime, linkedMedia, logoKinds, matches, mediaTypeOfFile,
  people, recipientOptions, sendTime, shortTracked, tickChannel, webUrlError,
} from './toolLogic';

assert.ok(matches('', undefined) && matches(' ALEX ', 'Alex Rivera') && !matches('zz', 'Alex', undefined));
assert.deepEqual([people(1), people(3)], ['1 person', '3 people']);
assert.equal(errorText(new Error('HTTP 502'), 'Try again.'), 'Try again.', 'a bare status code is not a message');
assert.equal(errorText(new Error('Number is invalid'), 'x'), 'Number is invalid');

// status
assert.deepEqual(jobState({ status: 'pending', attempts: 0 }), { label: 'Scheduled', tone: 'butter', reason: null });
assert.deepEqual(jobState({ status: 'pending', attempts: 1, lastError: 'daily_limit_exceeded' }), { label: 'Retrying', tone: 'butter', reason: 'WhatsApp daily message limit reached' });
assert.deepEqual(jobState({ status: 'dead', attempts: 5, lastError: 'SMTP authentication failed (535)' }), { label: 'Blocked', tone: 'blush', reason: 'Delivery issue' });
assert.equal(jobSummary([{ status: 'pending' }, { status: 'dead' }]), '2 scheduled messages · 1 blocked');
assert.equal(jobSummary([{ status: 'pending' }]), '1 scheduled message');

// times are on the business's clock
const now = new Date('2026-11-25T00:00:00Z');
assert.equal(jobTime('2026-11-27T02:00:00Z', 'Asia/Singapore', now), 'Fri 27 Nov, 10:00');
assert.equal(jobTime('2026-11-27T02:00:00Z', 'America/New_York', now), 'Thu 26 Nov, 21:00');
assert.equal(jobTime('2027-01-04T02:00:00Z', 'Asia/Singapore', now), 'Mon 4 Jan 2027, 10:00');
assert.equal(jobTime('', 'Asia/Singapore', now), 'As soon as possible');

assert.deepEqual(sendTime('now', '', '', 'Asia/Singapore', now), { iso: '' });
assert.deepEqual(sendTime('later', '2026-11-28', '09:00', 'Asia/Singapore', now), { iso: '2026-11-28T01:00:00.000Z' });
assert.deepEqual(sendTime('later', '2026-11-25', '07:45', 'Asia/Singapore', now), { error: 'Pick a time in the future.' }, '07:45 in Singapore is already past');
assert.deepEqual(sendTime('later', '', '09:00', 'Asia/Singapore', now), { error: 'Pick a date and a time.' });

// recipients: this channel's chats, then leads with a number and no chat on it (phone channels only)
const conv = (id: string, channelKind: string, contactValue: string, contactDisplayName = '', leadId?: string) => ({ id, channelKind, contactValue, contactDisplayName, leadId }) as InboxConversation;
const chats = [conv('a', 'whatsapp_web', '6581110001@c.us', 'Alex'), conv('b', 'instagram_meta', '17841', 'Zoe'), conv('c', 'whatsapp_web', '+65 8111 0002', '', 'l3')];
const leads = [
  { id: 'l1', name: 'Same number', phone: '+65 8111 0001' }, { id: 'l2', name: 'New person', phone: '+65 8111 0009' }, { id: 'l3', name: 'Has a chat', phone: '+65 8111 7777' },
  { id: 'l4', name: 'No phone', phone: '' }, { id: 'l5', name: 'Twin', phone: '+65 8111 0009' }, { id: 'l6', name: '', phone: '+65 8111 0008' },
];
assert.deepEqual(recipientOptions('whatsapp_web', chats, leads).map((r) => r.key), ['conv:a', 'conv:c', 'lead:l2', 'lead:l6']);
assert.deepEqual(recipientOptions('whatsapp_web', chats, leads)[0], { key: 'conv:a', conversationId: 'a', name: 'Alex', sub: '6581110001' }, 'the WhatsApp suffix is not shown');
assert.deepEqual(recipientOptions('whatsapp_web', chats, leads).at(-1), { key: 'lead:l6', name: '+65 8111 0008', sub: '', phone: '+65 8111 0008' });
assert.deepEqual(recipientOptions('instagram_meta', chats, leads).map((r) => r.key), ['conv:b'], 'a phone number can’t start an Instagram chat');

// media
assert.deepEqual([mediaTypeOfFile({ type: 'image/png', name: 'a.png' }), mediaTypeOfFile({ type: '', name: 'Menu.DOCX' }), mediaTypeOfFile({ type: 'application/zip', name: 'a.zip' })], ['image', 'document', null]);
assert.deepEqual(linkedMedia('https://example.com/p/brunch.JPG?x=1'), { type: 'image', url: 'https://example.com/p/brunch.JPG?x=1', name: 'brunch.JPG' });
assert.equal(linkedMedia('https://example.com/clip.mp4')!.type, 'video');
assert.equal(linkedMedia('example.com/a.png'), null);

// quick reply channels
const telegram = REPLY_CHANNELS.find((c) => c.id === 'telegram')!;
assert.ok(isTicked(['telegram'], telegram));
assert.deepEqual(tickChannel(['x_dm', 'telegram'], telegram, false), ['x_dm'], 'a kind with no checkbox is kept');
assert.deepEqual(tickChannel(['sms'], telegram, true), ['sms', 'telegram_mtproto', 'telegram']);
assert.deepEqual(logoKinds(['whatsapp_meta', 'sms', 'whatsapp_web']), ['whatsapp_web', 'sms']);

// tracked links
assert.equal(webUrlError('https://yourbusiness.com/book'), null);
for (const bad of ['', 'yourbusiness.com', 'ftp://a.com', 'https://localhost', 'https://a .com', 'javascript:alert(1)']) assert.ok(webUrlError(bad), bad);
assert.equal(destinationText('https://harbourcafe.com/book/'), 'harbourcafe.com/book');
assert.equal(shortTracked('https://links.example/api/v1/links/8f3a2c?leadId=1'), '…/links/8f3a2c');
assert.equal(shortTracked('https://short.example'), 'https://short.example');

console.log('inbox tool logic ok');
