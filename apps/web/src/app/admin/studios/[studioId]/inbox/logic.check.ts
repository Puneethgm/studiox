// Run: npx tsx "src/app/admin/studios/[studioId]/inbox/logic.check.ts"
import assert from 'node:assert/strict';
import type { InboxConversation, ThreadMessage } from './model';
import {
  CONTACT_RULES, applyView, attachmentKind, attachmentName, belongsInList, channelOptionLabel, contactName, displayContact, escalatedAgo,
  escalatedPath, fileSize, inboxQuery, isUnknown, legacyInboxQuery, listPath, mergeMessages, mergePage, openingHoursMessage, ownerFirstName,
  parseInboxParams, previewText, quickRepliesFor, sendFailureText, startableKinds, trackedLinkUrl, upsertConversation,
} from './logic';

const parse = (q: string) => parseInboxParams((k) => new URLSearchParams(q).get(k));
assert.deepEqual(parse(''), { tab: 'conversations', view: 'all', channel: '', status: 'open', q: '', conversationId: '' });
assert.deepEqual(parse('tab=quick-replies&view=escalated&channel=email_smtp&status=closed&q=ann&conversationId=c1'), { tab: 'quick-replies', view: 'escalated', channel: 'email_smtp', status: 'closed', q: 'ann', conversationId: 'c1' });
assert.equal(parse('tab=junk&view=junk&channel=fax&status=junk').channel, '');
assert.equal(parse('unresponded=true').view, 'needs-reply');
assert.equal(parse('unresponded=true&view=starred').view, 'starred');
assert.equal(inboxQuery(parse('')), '', 'defaults stay out of the address');
assert.equal(inboxQuery({ view: 'escalated', conversationId: 'conv-4' }), 'view=escalated&conversationId=conv-4');

// old addresses
assert.equal(legacyInboxQuery(new URLSearchParams('tab=escalation&conversationId=conv-4')), 'tab=conversations&conversationId=conv-4&view=escalated');
assert.equal(legacyInboxQuery(new URLSearchParams('tab=automated_messages')), 'tab=scheduled');
assert.equal(legacyInboxQuery(new URLSearchParams('tab=snippets')), 'tab=quick-replies');
assert.equal(legacyInboxQuery(new URLSearchParams('tab=trigger_links')), 'tab=links');
assert.equal(legacyInboxQuery(new URLSearchParams('tab=scheduled')), null);
assert.equal(legacyInboxQuery(new URLSearchParams('')), null);

assert.equal(listPath('/b', { channel: '', status: 'open' }, ''), '/b/conversations?limit=50&offset=0&status=open&escalated=false');
assert.equal(listPath('/b', { channel: 'sms', status: 'snoozed' }, 'a b', 50), '/b/conversations?limit=50&offset=50&status=snoozed&escalated=false&channelKind=sms&search=a+b');
assert.equal(escalatedPath('/b', { channel: '' }, ''), '/b/conversations?limit=50&escalated=true');

const conv = (id: string, over: Partial<InboxConversation> = {}) => ({ id, studioId: 's', channelAccountId: '', channelKind: 'whatsapp_web', contactIdentityId: '', contactDisplayName: id, contactValue: '+1', externalThreadId: '', status: 'open', unreadCount: 0, lastMessageAt: '2026-11-25T10:00:00Z', lastMessagePreview: 'hi', lastMessageDirection: 'inbound', aiEnabled: true, dndEnabled: false, createdAt: '', updatedAt: '', isStarred: false, ...over }) as InboxConversation;
assert.equal(belongsInList(conv('a'), { channel: '', status: 'open' }), true);
assert.equal(belongsInList(conv('a', { escalatedAt: 'x' }), { channel: '', status: 'open' }), false);
assert.equal(belongsInList(conv('a', { channelKind: 'sms' }), { channel: 'telegram', status: 'open' }), false);
assert.equal(displayContact('6591234567@c.us'), '6591234567');
assert.equal(displayContact('hello@harbourcafe.com'), 'hello@harbourcafe.com', 'an email keeps its domain');
assert.equal(contactName(conv('a', { contactDisplayName: '', contactValue: '123@lid' })), '123');
assert.deepEqual([isUnknown('Unknown visitor'), isUnknown('+65 8123'), isUnknown('李明'), isUnknown('Ann')], [true, true, false, false]);

const rows = [conv('Ann', { unreadCount: 2 }), conv('Bob', { isStarred: true, lastMessageDirection: 'outbound' }), conv('Cara', { status: 'closed' })];
assert.deepEqual(['all', 'unread', 'needs-reply', 'starred'].map((v) => applyView(rows, v as never, '').map((c) => c.id)), [['Ann', 'Bob', 'Cara'], ['Ann'], ['Ann'], ['Bob']]);
assert.deepEqual(applyView(rows, 'all', 'bo').map((c) => c.id), ['Bob']);

// live updates keep the later pages
const old = [conv('1', { lastMessageAt: '3' }), conv('2', { lastMessageAt: '2' }), conv('51', { lastMessageAt: '1' })];
assert.deepEqual(mergePage(old, [conv('2', { lastMessageAt: '9' }), conv('new', { lastMessageAt: '8' })]).map((c) => c.id), ['2', 'new', '1', '51']);
assert.deepEqual(upsertConversation(old, conv('51', { lastMessageAt: '7' }), true).map((c) => c.id), ['51', '1', '2']);
assert.deepEqual(upsertConversation(old, conv('1'), false).map((c) => c.id), ['2', '51']);
const msg = (id: string, sentAt: string, status = 'sent') => ({ id, sentAt, status }) as ThreadMessage;
assert.deepEqual(mergeMessages([msg('old', '1'), msg('a', '2')], [msg('a', '2', 'read'), msg('b', '3')]).map((m) => `${m.id}:${m.status}`), ['old:sent', 'a:read', 'b:sent']);

assert.equal(previewText(conv('a', { lastMessagePreview: 'See you', lastMessageDirection: 'outbound' })), 'You: See you');
assert.equal(previewText(conv('a', { lastMessagePreview: 'See you', lastMessageDirection: 'outbound', lastMessageSourceKind: 'ai' })), 'AI: See you');
assert.equal(previewText(conv('a', { lastMessagePreview: 'Sam: two more', lastMessageSenderName: 'Sam' })), 'Sam: two more', 'no doubled name');
assert.equal(previewText(conv('a', { lastMessagePreview: 'two more', lastMessageSenderName: 'Sam' })), 'Sam: two more');
assert.equal(previewText(conv('a', { lastMessagePreview: '📷 Photo' })), 'Photo');
assert.deepEqual([escalatedAgo('4 min ago'), escalatedAgo('Yesterday')], ['Escalated 4 min ago', 'Escalated yesterday']);

const users = [{ id: '1', email: 'owner@x.com', role: '', firstName: 'Marta', lastName: 'Rossi' }, { id: '2', email: 'sam@x.com', role: '', username: 'sam' }];
assert.deepEqual([ownerFirstName('owner@x.com', users), ownerFirstName('Marta', users), ownerFirstName('sam@x.com', users), ownerFirstName('gone@x.com', users), ownerFirstName('', users)], ['Marta', 'Marta', 'Sam', 'Gone', '']);
assert.equal(channelOptionLabel('whatsapp_web', ['whatsapp_web', 'whatsapp_meta', 'sms']), 'WhatsApp (QR code)');
assert.equal(channelOptionLabel('whatsapp_web', ['whatsapp_web', 'sms']), 'WhatsApp');

assert.equal(CONTACT_RULES.sms!.check('+65 8123 4567'), null);
assert.ok(CONTACT_RULES.sms!.check('81234567'));
assert.ok(CONTACT_RULES.sms!.check('+12'));
assert.equal(CONTACT_RULES.telegram!.check('-100123456'), null);
assert.ok(CONTACT_RULES.instagram_meta!.check('@harbour'));
assert.equal(CONTACT_RULES.messenger_meta!.hint, 'Messenger ID');
assert.equal(CONTACT_RULES.instagram_meta!.hint, 'Instagram user ID');
assert.deepEqual(startableKinds(['email_smtp', 'sms', 'whatsapp_web', 'google_ads']), ['whatsapp_web', 'sms']);

const tpl = (id: string, channelKinds: string[]) => ({ id, name: id, body: '', channelKinds, createdAt: '' });
assert.deepEqual(quickRepliesFor([tpl('any', []), tpl('sms', ['sms']), tpl('ig', ['instagram_meta'])], 'sms').map((t) => t.id), ['any', 'sms']);

// tracked links: only a public address, never localhost
assert.equal(trackedLinkUrl({ id: 'tl-1' }, undefined, undefined), null);
assert.equal(trackedLinkUrl({ id: 'tl-1' }, 'l1', 'http://localhost:8080'), null);
assert.equal(trackedLinkUrl({ id: 'tl-1' }, 'l1', 'http://127.0.0.1:8080'), null);
assert.equal(trackedLinkUrl({ id: 'tl-1' }, 'l1', 'https://api.x.com/'), 'https://api.x.com/api/v1/links/tl-1?leadId=l1');
assert.equal(trackedLinkUrl({ id: 'tl-1', trackedUrl: 'https://go.x.com/a?u=1' }, 'l1'), 'https://go.x.com/a?u=1&leadId=l1');
assert.equal(trackedLinkUrl({ id: 'tl-1', trackedUrl: 'https://go.x.com/a' }), 'https://go.x.com/a');

// opening hours in the business's zone: 23:30 UTC on Sunday 22 Nov is already Monday morning in Singapore
const slots = [{ day: 'Monday', times: ['17:30', '07:00', '09:00'] }, { day: 'Saturday', times: ['10:00'] }];
const at = new Date('2026-11-22T23:30:00Z'); // 07:30 Mon in Singapore, 18:30 Sun in New York
assert.equal(openingHoursMessage(slots, 'Asia/Singapore', at), 'Please pick a time:\n\n- Mon 23 Nov, 09:00\n- Mon 23 Nov, 17:30\n- Sat 28 Nov, 10:00');
assert.ok(openingHoursMessage(slots, 'America/New_York', at)!.includes('- Mon 23 Nov, 07:00'), 'in New York all of Monday is still ahead');
assert.equal(openingHoursMessage([], 'Asia/Singapore', at), null);
assert.equal(openingHoursMessage([{ day: 'Monday', times: [] }], 'Asia/Singapore', at), null);

assert.equal(sendFailureText('X API rate limit reached — the recipient must message you again before you can reply.'), 'The customer has to message you again before you can reply');
assert.equal(sendFailureText('daily_limit_exceeded'), 'WhatsApp daily message limit reached');
assert.equal(sendFailureText('rate limit'), 'The channel’s send limit was reached');
assert.equal(sendFailureText(undefined), 'Send failed');

assert.deepEqual([{ type: 'image' }, { type: 'document' }, { type: 'video' }, { type: '' }, { type: 'file', mime: 'application/pdf' }].map(attachmentKind), ['image', 'document', 'video', 'image', 'document']);
assert.equal(attachmentName({ type: 'document', name: 'Menu.pdf', url: '/u/abc.pdf' }), 'Menu.pdf');
assert.equal(attachmentName({ type: 'document', url: '/u/My%20menu.pdf?sig=1' }), 'My menu.pdf');
assert.deepEqual([fileSize(900), fileSize(2_500_000), fileSize(undefined)], ['1 KB', '2.4 MB', '']);

console.log('inbox logic ok');
