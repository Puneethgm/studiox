// Pure rules for the Scheduled, Quick replies and Tracked links tabs (no React, no fetching). Self-check: toolLogic.check.ts.

import { zonedToInstant } from '@/app/admin/social-planner/zone';
import { formatDayMonth, inZone } from '@/lib/datetime';
import { jobFailureReason } from '@/lib/jobFailureReason';
import type { Attachment, ChannelKind, Lead } from '@/lib/types';
import { CONTACT_RULES, channelLabel, contactName, displayContact, sortKinds } from './logic';
import type { InboxConversation, PendingJob } from './model';

/** True when `query` is in any of the fields, ignoring case. An empty query matches everything. */
export const matches = (query: string, ...fields: (string | undefined)[]) => {
  const q = query.trim().toLowerCase();
  return !q || fields.some((f) => f?.toLowerCase().includes(q));
};
export const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
export const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message && !/^HTTP \d+$/.test(e.message) ? e.message : fallback);

// ───────── Scheduled ─────────

export interface JobState { label: 'Scheduled' | 'Retrying' | 'Blocked'; tone: 'butter' | 'blush'; reason: string | null }
/** "dead" gave up (Blocked); one that failed and will be tried again is Retrying; the rest are waiting. */
export function jobState(job: Pick<PendingJob, 'status' | 'attempts' | 'lastError'>): JobState {
  if (job.status === 'dead') return { label: 'Blocked', tone: 'blush', reason: jobFailureReason(job.lastError) };
  if (job.lastError && job.attempts > 0) return { label: 'Retrying', tone: 'butter', reason: jobFailureReason(job.lastError) };
  return { label: 'Scheduled', tone: 'butter', reason: null };
}

export function jobSummary(jobs: Pick<PendingJob, 'status'>[]): string {
  const blocked = jobs.filter((j) => j.status === 'dead').length;
  return `${jobs.length} scheduled ${jobs.length === 1 ? 'message' : 'messages'}${blocked ? ` · ${blocked} blocked` : ''}`;
}

/** "Fri 27 Nov, 10:00" on the business's clock; the year is added when it isn't this one. */
export function jobTime(iso: string, timeZone: string | undefined, now: Date = new Date()): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return 'As soon as possible';
  const d = inZone(timeZone, at);
  const clock = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const year = d.getFullYear() === inZone(timeZone, now).getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${formatDayMonth(d)}${year}, ${clock}`;
}

/** What the API is told: '' to send now, else the instant the picked date and time mean in the business's zone. */
export function sendTime(when: 'now' | 'later', date: string, time: string, timeZone: string | undefined, now: Date = new Date()): { iso: string; error?: undefined } | { error: string } {
  if (when === 'now') return { iso: '' };
  if (!date || !time) return { error: 'Pick a date and a time.' };
  const at = zonedToInstant(date, time, timeZone);
  if (Number.isNaN(at.getTime())) return { error: 'Pick a date and a time.' };
  return at.getTime() <= now.getTime() ? { error: 'Pick a time in the future.' } : { iso: at.toISOString() };
}

export interface Recipient {
  /** `conv:<id>` or `lead:<id>`. */
  key: string;
  name: string;
  sub: string;
  conversationId?: string;
  /** A lead with no chat on this channel yet: one is started with this number before the message is scheduled. */
  phone?: string;
}

/** Channels where a phone number is enough to start a chat (WhatsApp and SMS). */
export const reachableByPhone = (kind: ChannelKind) => CONTACT_RULES[kind]?.field === 'Phone number';
const digits = (v: string) => v.replace(/\D/g, '').slice(-10);

/** Who a message on `channel` can go to: its chats, then (on phone channels) leads with a number and no chat there yet. */
export function recipientOptions(channel: ChannelKind, conversations: InboxConversation[], leads: Pick<Lead, 'id' | 'name' | 'phone'>[]): Recipient[] {
  const chats = conversations.filter((c) => c.channelKind === channel);
  const out: Recipient[] = chats.map((c) => {
    const name = contactName(c), sub = displayContact(c.contactValue);
    return { key: `conv:${c.id}`, conversationId: c.id, name, sub: sub === name ? '' : sub };
  });
  if (!reachableByPhone(channel)) return out;
  const known = new Set(chats.map((c) => digits(c.contactValue)).filter(Boolean));
  const knownLeads = new Set(chats.map((c) => c.leadId).filter(Boolean));
  for (const l of leads) {
    const n = digits(l.phone ?? '');
    if (!n || knownLeads.has(l.id) || known.has(n)) continue;
    known.add(n); // two leads with one number are one recipient
    out.push({ key: `lead:${l.id}`, name: l.name?.trim() || l.phone, sub: l.name?.trim() ? l.phone : '', phone: l.phone });
  }
  return out;
}

// ───────── Media ─────────

export const MEDIA_ACCEPT = 'image/*,video/*,.pdf,.doc,.docx';
export const mediaTypeOfFile = (f: { type: string; name: string }): 'image' | 'video' | 'document' | null =>
  f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : /\.(pdf|docx?)$/i.test(f.name) ? 'document' : null;

/** A pasted link as an attachment, typed by its file extension. null = not a web link. */
export function linkedMedia(value: string): Attachment | null {
  const url = value.trim();
  if (webUrlError(url)) return null;
  const path = url.split(/[?#]/)[0]!;
  const last = path.split('/').filter(Boolean).pop() ?? '';
  const type = /\.(mp4|webm|ogg|mov)$/i.test(path) ? 'video' : /\.(jpe?g|png|gif|webp)$/i.test(path) ? 'image' : 'document';
  return { type, url, name: last };
}

// ───────── Quick replies ─────────

export interface ChannelChoice { id: string; label: string; kinds: ChannelKind[] }
/** The checkboxes on a quick reply. "Telegram" covers both ways of connecting it. */
export const REPLY_CHANNELS: ChannelChoice[] = [
  { id: 'whatsapp_web', label: 'WhatsApp (QR)', kinds: ['whatsapp_web'] },
  { id: 'whatsapp_meta', label: 'WhatsApp (Cloud)', kinds: ['whatsapp_meta'] },
  { id: 'instagram_meta', label: 'Instagram', kinds: ['instagram_meta'] },
  { id: 'messenger_meta', label: 'Messenger', kinds: ['messenger_meta'] },
  { id: 'sms', label: 'SMS', kinds: ['sms'] },
  { id: 'telegram', label: 'Telegram', kinds: ['telegram_mtproto', 'telegram'] },
  { id: 'email_smtp', label: 'Email', kinds: ['email_smtp'] },
];
export const isTicked = (kinds: string[], choice: ChannelChoice) => choice.kinds.some((k) => kinds.includes(k));
/** Kinds with no checkbox (set elsewhere) are left as they are. */
export function tickChannel(kinds: string[], choice: ChannelChoice, on: boolean): string[] {
  const rest = kinds.filter((k) => !(choice.kinds as string[]).includes(k));
  return on ? [...rest, ...choice.kinds] : rest;
}
/** One logo per channel name: the two WhatsApp connections share one. */
export function logoKinds(kinds: string[]): ChannelKind[] {
  const seen = new Set<string>();
  return sortKinds(kinds as ChannelKind[]).filter((k) => !seen.has(channelLabel(k)) && !!seen.add(channelLabel(k)));
}

// ───────── Tracked links ─────────

/** Why this can't be a destination, or null. Only full http(s) addresses with a real host name. */
export function webUrlError(value: string): string | null {
  const v = value.trim();
  if (!v) return 'Enter the address people should land on.';
  if (!/^https?:\/\//i.test(v)) return 'Start the address with https://';
  if (/\s/.test(v)) return 'An address can’t contain spaces.';
  try { return new URL(v).hostname.includes('.') ? null : 'Enter a full web address, like https://yourbusiness.com/book.'; }
  catch { return 'Enter a full web address, like https://yourbusiness.com/book.'; }
}
/** "yourbusiness.com/book": the address without its protocol or a trailing slash. */
export const destinationText = (url: string) => url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
/** "…/links/8f3a2c": the end of the tracked address, enough to tell two apart. */
export function shortTracked(url: string): string {
  const parts = url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0]!.split('/').filter(Boolean);
  return parts.length ? `…/${parts.slice(-2).join('/')}` : url;
}
