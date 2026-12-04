// Pure rules for the inbox (no React, no fetching). Self-check: logic.check.ts.

import { formatDayMonth, inZone } from '@/lib/datetime';
import { jobFailureReason } from '@/lib/jobFailureReason';
import type { ChannelKind, Studio } from '@/lib/types';
import type { InboxAttachment, InboxConversation, InboxParams, InboxTab, InboxView, StatusFilter, Teammate, Template, ThreadMessage, TriggerLink } from './model';

export const PAGE_SIZE = 50;
export const MESSAGES_PAGE = 200;

export const TABS: { key: InboxTab; label: string }[] = [
  { key: 'conversations', label: 'Conversations' }, { key: 'scheduled', label: 'Scheduled' }, { key: 'quick-replies', label: 'Quick replies' }, { key: 'links', label: 'Tracked links' }, { key: 'broadcasts', label: 'Broadcasts' },
];
export const VIEWS: { key: InboxView; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'unread', label: 'Unread' }, { key: 'needs-reply', label: 'Needs reply' }, { key: 'starred', label: 'Starred' }, { key: 'escalated', label: 'Escalated' },
];
export const STATUSES: { key: StatusFilter; label: string }[] = [{ key: 'open', label: 'Open' }, { key: 'snoozed', label: 'Snoozed' }, { key: 'closed', label: 'Closed' }];

export const CHANNEL_KINDS: ChannelKind[] = ['whatsapp_web', 'whatsapp_meta', 'instagram_meta', 'messenger_meta', 'sms', 'telegram_mtproto', 'telegram', 'line', 'x_dm', 'email_smtp', 'google_ads'];
const CHANNEL_LABEL: Record<ChannelKind, string> = {
  whatsapp_web: 'WhatsApp', whatsapp_meta: 'WhatsApp', instagram_meta: 'Instagram', messenger_meta: 'Messenger', sms: 'SMS',
  telegram: 'Telegram', telegram_mtproto: 'Telegram', line: 'LINE', x_dm: 'X', email_smtp: 'Email', google_ads: 'Google Ads',
};
export const channelLabel = (k: ChannelKind) => CHANNEL_LABEL[k] ?? k;
const CHANNEL_WAY: Partial<Record<ChannelKind, string>> = { whatsapp_web: 'QR code', whatsapp_meta: 'Business API', telegram_mtproto: 'QR code', telegram: 'Bot' };
/** In a list of channels, two that share a name say which way they connect. */
export function channelOptionLabel(kind: ChannelKind, kinds: ChannelKind[]): string {
  const twin = kinds.some((k) => k !== kind && channelLabel(k) === channelLabel(kind));
  return twin && CHANNEL_WAY[kind] ? `${channelLabel(kind)} (${CHANNEL_WAY[kind]})` : channelLabel(kind);
}
export const sortKinds = (kinds: Iterable<ChannelKind>) => [...new Set(kinds)].sort((a, b) => CHANNEL_KINDS.indexOf(a) - CHANNEL_KINDS.indexOf(b));

// ───────── The address ─────────

type Get = (key: string) => string | null | undefined;
const oneOf = <T extends string>(v: string | null | undefined, all: readonly T[], fallback: T): T => ((all as readonly string[]).includes(v ?? '') ? (v as T) : fallback);

/** `?unresponded=true` (the dashboard's link) selects "Needs reply" when no view is named. */
export function parseInboxParams(get: Get): InboxParams {
  return {
    tab: oneOf(get('tab'), TABS.map((t) => t.key), 'conversations'),
    view: oneOf(get('view'), VIEWS.map((v) => v.key), get('unresponded') === 'true' ? 'needs-reply' : 'all'),
    channel: oneOf<ChannelKind | ''>(get('channel'), CHANNEL_KINDS, ''),
    status: oneOf(get('status'), STATUSES.map((s) => s.key), 'open'),
    q: (get('q') ?? '').slice(0, 100),
    conversationId: get('conversationId') ?? '',
  };
}

export function inboxQuery(p: Partial<InboxParams>): string {
  const q = new URLSearchParams();
  if (p.tab && p.tab !== 'conversations') q.set('tab', p.tab);
  if (p.view && p.view !== 'all') q.set('view', p.view);
  if (p.channel) q.set('channel', p.channel);
  if (p.status && p.status !== 'open') q.set('status', p.status);
  if (p.q) q.set('q', p.q);
  if (p.conversationId) q.set('conversationId', p.conversationId);
  return q.toString();
}

const OLD_TABS: Record<string, [InboxTab, InboxView?]> = {
  escalation: ['conversations', 'escalated'], automated_messages: ['scheduled'], snippets: ['quick-replies'], trigger_links: ['links'],
};
/** The new query for an old address (`?tab=escalation&conversationId=…`), keeping every other param. null = already new. */
export function legacyInboxQuery(sp: URLSearchParams): string | null {
  const old = OLD_TABS[sp.get('tab') ?? ''];
  if (!old) return null;
  const q = new URLSearchParams(sp);
  q.set('tab', old[0]);
  if (old[1]) q.set('view', old[1]);
  return q.toString();
}

// ───────── What to ask the API, and what to show ─────────

/** The main list: one status, one channel or all, escalated chats left out (they live under Escalated). */
export function listPath(base: string, p: Pick<InboxParams, 'channel' | 'status'>, search: string, offset = 0, limit = PAGE_SIZE): string {
  const q = new URLSearchParams({ limit: String(limit), offset: String(offset), status: p.status, escalated: 'false' });
  if (p.channel) q.set('channelKind', p.channel);
  if (search) q.set('search', search);
  return `${base}/conversations?${q}`;
}
export function escalatedPath(base: string, p: Pick<InboxParams, 'channel'>, search: string): string {
  const q = new URLSearchParams({ limit: String(PAGE_SIZE), escalated: 'true' });
  if (p.channel) q.set('channelKind', p.channel);
  if (search) q.set('search', search);
  return `${base}/conversations?${q}`;
}

/** Does this chat belong in the main list for these filters? (Used when a live update hands us one chat.) */
export const belongsInList = (c: InboxConversation, p: Pick<InboxParams, 'channel' | 'status'>) =>
  !c.escalatedAt && c.status === p.status && (!p.channel || c.channelKind === p.channel);

/** @c.us / @lid / @s.whatsapp.net are WhatsApp's own suffixes, not part of the number. */
export const displayContact = (value: string) => (value ? value.replace(/@(c\.us|lid|s\.whatsapp\.net|g\.us)$/i, '') : value);
export const contactName = (c: Pick<InboxConversation, 'contactDisplayName' | 'contactValue'>) => c.contactDisplayName?.trim() || displayContact(c.contactValue) || 'Unknown visitor';
/** No name to make initials from: the avatar shows "?". */
export const isUnknown = (name: string) => !name || /^unknown( visitor)?$/i.test(name) || !/\p{L}/u.test(name);

/** The tabs the API has no filter for are applied here, with the instant (as you type) search. */
export function applyView<T extends InboxConversation>(rows: T[], view: InboxView, query: string): T[] {
  const q = query.trim().toLowerCase();
  return rows.filter((c) =>
    (view !== 'unread' || c.unreadCount > 0) &&
    (view !== 'needs-reply' || (c.status === 'open' && c.lastMessageDirection === 'inbound')) &&
    (view !== 'starred' || c.isStarred) &&
    (!q || [c.contactDisplayName, c.contactValue, displayContact(c.contactValue ?? '')].some((v) => (v ?? '').toLowerCase().includes(q))));
}

export const countUnread = (rows: InboxConversation[]) => rows.filter((c) => c.unreadCount > 0).length;

const newestFirst = (a: InboxConversation, b: InboxConversation) => b.lastMessageAt.localeCompare(a.lastMessageAt);

/** A fresh first page into what's loaded: updated and new chats move into place, later pages stay. */
export function mergePage<T extends InboxConversation>(loaded: T[], page: T[]): T[] {
  const byId = new Map(loaded.map((c) => [c.id, c]));
  page.forEach((c) => byId.set(c.id, c));
  return [...byId.values()].sort(newestFirst);
}
/** One chat from a live update: put it in its place, or drop it if it no longer belongs. */
export function upsertConversation<T extends InboxConversation>(loaded: T[], conv: T, keep: boolean): T[] {
  const rest = loaded.filter((c) => c.id !== conv.id);
  return keep ? [...rest, conv].sort(newestFirst) : rest;
}

/**
 * The newest messages into the open thread: new ones are added, changed ones (a delivery tick, a deletion) replaced, and the
 * older pages already loaded stay. The API has no "newer than" parameter, so we ask for the latest few and match by id.
 */
export function mergeMessages(loaded: ThreadMessage[], latest: ThreadMessage[]): ThreadMessage[] {
  const byId = new Map(loaded.map((m) => [m.id, m]));
  latest.forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

export function previewText(c: InboxConversation): string {
  const text = c.lastMessagePreview?.replace(/^📷\s*/u, '') ?? '';
  const who = c.lastMessageSenderName?.trim();
  if (who) return text.startsWith(`${who}:`) ? text : `${who}: ${text}`;
  if (c.lastMessageDirection !== 'outbound') return text;
  return `${c.lastMessageSourceKind === 'ai' ? 'AI' : 'You'}: ${text}`;
}
export const isPhotoPreview = (c: InboxConversation) => /^📷/u.test(c.lastMessagePreview ?? '') || c.lastMessagePreview === 'Photo';

export const escalatedAgo = (words: string) => `Escalated ${words === 'Yesterday' ? 'yesterday' : words}`;

// ───────── People ─────────

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const teammateName = (u: Teammate) => [u.firstName, u.lastName].filter(Boolean).join(' ') || (u.username ? capital(u.username) : '') || u.email.split('@')[0]!;
export const firstNameOf = (u: Teammate) => u.firstName || teammateName(u).split(' ')[0]!;
/** A lead's owner is stored as an email; older rows hold a name. */
export function findTeammate(owner: string | undefined, users: Teammate[]): Teammate | undefined {
  const o = owner?.trim().toLowerCase();
  if (!o) return undefined;
  return users.find((u) => u.email.toLowerCase() === o) ?? users.find((u) => [u.firstName, u.username].some((v) => v?.toLowerCase() === o));
}
export function ownerFirstName(owner: string | undefined, users: Teammate[]): string {
  if (!owner?.trim()) return '';
  const u = findTeammate(owner, users);
  return u ? firstNameOf(u) : capital(owner.split('@')[0]!);
}

// ───────── Starting a chat ─────────

export interface ContactRule { field: string; hint: string; placeholder: string; check: (v: string) => string | null }
const phone: ContactRule = {
  field: 'Phone number', hint: 'Phone number with country code, e.g. +65 8123 4567', placeholder: '+65 8123 4567',
  check: (v) => (/^\+\d[\d\s().-]{5,}$/.test(v) && v.replace(/\D/g, '').length >= 8 && v.replace(/\D/g, '').length <= 15 ? null : 'Enter the number with its country code, starting with +.'),
};
const numericId = (field: string, hint: string, signed = false): ContactRule => ({
  field, hint, placeholder: '', check: (v) => ((signed ? /^-?\d{4,}$/ : /^\d{4,}$/).test(v) ? null : `Enter the ${hint}: numbers only.`),
});
const lineUserId: ContactRule = {
  field: 'LINE user ID', hint: 'LINE user ID (starts with U, 33 characters)', placeholder: 'U4af4980629...',
  check: (v) => (/^U[0-9a-f]{32}$/i.test(v) ? null : 'Enter the LINE user ID: starts with U, 33 characters.'),
};
/** What to type for each channel. Channels that can't start a chat from here aren't listed. */
export const CONTACT_RULES: Partial<Record<ChannelKind, ContactRule>> = {
  whatsapp_web: phone, whatsapp_meta: phone, sms: phone,
  telegram: numericId('Chat ID', 'Telegram chat ID', true), telegram_mtproto: numericId('Chat ID', 'Telegram chat ID', true),
  instagram_meta: numericId('User ID', 'Instagram user ID'),
  messenger_meta: numericId('Messenger ID', 'Messenger ID'),
  line: lineUserId,
};
export const startableKinds = (connected: ChannelKind[]) => sortKinds(connected).filter((k) => CONTACT_RULES[k]);

// ───────── The composer ─────────

/** A saved reply is offered where it was written for: its channels, or everywhere when it names none. */
export const quickRepliesFor = (all: Template[], kind: ChannelKind) => all.filter((t) => !t.channelKinds?.length || t.channelKinds.includes(kind));

/**
 * The address a customer is sent. Only a public one: the API's own `trackedUrl`, or the public API base from
 * NEXT_PUBLIC_API_URL. With neither, null, and the composer doesn't offer tracked links.
 */
export function trackedLinkUrl(link: Pick<TriggerLink, 'id' | 'trackedUrl'>, leadId?: string, base?: string): string | null {
  const root = link.trackedUrl || (base && /^https?:\/\//.test(base) && !/\/\/(localhost|127\.|\[::1\])/.test(base) ? `${base.replace(/\/$/, '')}/api/v1/links/${encodeURIComponent(link.id)}` : '');
  if (!root) return null;
  return leadId ? `${root}${root.includes('?') ? '&' : '?'}leadId=${encodeURIComponent(leadId)}` : root;
}

/**
 * The next 7 days of the business's opening hours as a message, in the business's time zone ("Mon 24 Nov, 09:00").
 * Times already past today are left out. null = no hours are set; '' = none in the next 7 days.
 */
export function openingHoursMessage(slots: Studio['availabilitySlots'], timeZone: string | undefined, now: Date = new Date()): string | null {
  if (!slots?.some((s) => s.times?.length)) return null;
  const local = inZone(timeZone, now);
  const clock = `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`;
  const lines: string[] = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(local.getFullYear(), local.getMonth(), local.getDate() + i);
    const weekday = day.toLocaleDateString('en-US', { weekday: 'long' });
    const times = slots.filter((s) => s.day === weekday).flatMap((s) => s.times ?? []).filter((t) => i > 0 || t > clock).sort();
    for (const t of times) lines.push(`${day.toLocaleDateString('en-GB', { weekday: 'short' })} ${formatDayMonth(day)}, ${t}`);
  }
  return lines.length ? `Please pick a time:\n\n${lines.map((l) => `- ${l}`).join('\n')}` : '';
}

// ───────── Messages ─────────

/** Why a message wasn't sent, in plain words (the broadcast and job mapping, plus the reply-window cases a chat can hit). */
export function sendFailureText(reason?: string): string {
  const r = reason ?? '';
  if (/must message you again|24.?hour|outside the (allowed|reply) window|re-?engagement/i.test(r)) return 'The customer has to message you again before you can reply';
  if (/rate limit/i.test(r) && !/whatsapp/i.test(r)) return 'The channel’s send limit was reached';
  return jobFailureReason(r);
}

export function attachmentKind(a: InboxAttachment): 'image' | 'video' | 'audio' | 'document' {
  if (a.type === 'video' || a.mime?.startsWith('video/')) return 'video';
  if (a.type === 'audio' || a.mime?.startsWith('audio/')) return 'audio';
  if (a.type === 'document' || (a.mime && !a.mime.startsWith('image/'))) return 'document';
  return 'image';
}
export function attachmentName(a: InboxAttachment): string {
  if (a.name?.trim()) return a.name;
  const last = (a.url ?? '').split(/[?#]/)[0]!.split('/').filter(Boolean).pop() ?? '';
  try { return decodeURIComponent(last) || 'File'; } catch { return last || 'File'; }
}
export function fileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
