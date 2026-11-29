// Pure logic for the global Social planner (no React): the post type, URL filters, the day-grouped order, labels.
// Shared by the server page (page-range redirect) and the client view. Self-check: data.check.ts.

import { PAGE_SIZE } from '../campaigns/data';
import { dayNumber, partsIn, ymdIn } from './zone';

export { PAGE_SIZE, lastPage, parsePage, withPage } from '../campaigns/data';

export const PLATFORMS = ['Instagram', 'Facebook', 'Google Ads', 'X (Twitter)'] as const;
export type PlatformName = (typeof PLATFORMS)[number];
export type PostStatus = 'scheduled' | 'draft' | 'published' | 'failed';

/** `?platform=` values. */
export const PLATFORM_PARAM: Record<PlatformName, string> = { Instagram: 'instagram', Facebook: 'facebook', 'Google Ads': 'google-ads', 'X (Twitter)': 'x' };
/** Short names for the UI ("X", not "X (Twitter)"). */
export const PLATFORM_SHORT: Record<PlatformName, string> = { Instagram: 'Instagram', Facebook: 'Facebook', 'Google Ads': 'Google Ads', 'X (Twitter)': 'X' };
export const STATUS_LABEL: Record<PostStatus, string> = { scheduled: 'Scheduled', draft: 'Draft', published: 'Published', failed: 'Failed' };

/** The key a post is saved under when it has no campaign (what the API has always been sent). */
export const NO_CAMPAIGN = 'General Promo';

export interface Post {
  id: string;
  /** The business that owns the post. The API says "studio". */
  studioId: string;
  /** Campaign name; '' when none. */
  campaign: string;
  campaignShareUrl?: string;
  platform: PlatformName;
  copy: string;
  mediaUrl?: string;
  status: PostStatus;
  deliveryMode?: 'unknown' | 'mock' | 'live';
  externalResourceName?: string;
  scheduledAt: string;
  storyLinkPostedAt?: string;
}

const isPlatform = (v: unknown): v is PlatformName => (PLATFORMS as readonly unknown[]).includes(v);
const isStatus = (v: unknown): v is PostStatus => v === 'scheduled' || v === 'draft' || v === 'published' || v === 'failed';

/** One API row → Post. Rows we can't make sense of (no id, unknown platform or status) are dropped, not guessed at.
 * A business's own list carries no `studioId`: pass that business's id as `studioId` so every post knows its owner. */
export function toPost(r: unknown, studioId = ''): Post | null {
  const o = r as Record<string, unknown> | null;
  if (!o || typeof o.id !== 'string' || !isPlatform(o.platform) || !isStatus(o.status)) return null;
  const s = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const campaign = s(o.campaign) ?? s(o.campaignName) ?? '';
  return {
    id: o.id,
    studioId: s(o.studioId) ?? studioId,
    campaign: campaign === NO_CAMPAIGN ? '' : campaign,
    campaignShareUrl: s(o.campaignShareUrl) || undefined,
    platform: o.platform,
    copy: s(o.copy) ?? '',
    mediaUrl: s(o.mediaUrl) || undefined,
    status: o.status,
    deliveryMode: o.deliveryMode === 'mock' || o.deliveryMode === 'live' || o.deliveryMode === 'unknown' ? o.deliveryMode : undefined,
    externalResourceName: s(o.externalResourceName),
    scheduledAt: s(o.scheduledAt) ?? '',
    storyLinkPostedAt: s(o.storyLinkPostedAt) || undefined,
  };
}

/** The list endpoint's body → posts. null = it wasn't a list (an error, not "no posts"). */
export function parsePosts(body: unknown, studioId = ''): Post[] | null {
  return Array.isArray(body) ? body.map((r) => toPost(r, studioId)).filter((p): p is Post => p !== null) : null;
}

// ───────── The rescued draft (session expired while writing) ─────────

/** What the sheet saves when the session dies, and what it restores from. */
export interface PostDraft {
  businessId: string;
  /** Campaign NAME, or ''. */
  campaign: string;
  platform: PlatformName;
  copy: string;
  mediaUrl: string;
  mediaName: string;
  /** YYYY-MM-DD or ''. */
  date: string;
  /** HH:MM or ''. */
  time: string;
  editingId: string | null;
}

/** Read a saved draft. Also accepts the shape the old planner saved (no business, `newPost…` names); such a draft restores as a NEW post. Empty copy = nothing to rescue. */
export function normalizeDraft(raw: unknown): PostDraft | null {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!o) return null;
  const old = 'newPostContent' in o;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const copy = str(old ? o.newPostContent : o.copy);
  if (!copy.trim()) return null;
  const platform = old ? o.newPostPlatform : o.platform;
  const campaign = str(old ? o.newPostCampaign : o.campaign);
  return {
    businessId: old ? '' : str(o.businessId),
    campaign: campaign === NO_CAMPAIGN ? '' : campaign,
    platform: isPlatform(platform) ? platform : 'Instagram',
    copy,
    mediaUrl: str(o.mediaUrl),
    mediaName: str(o.mediaName),
    date: str(old ? o.newPostDate : o.date),
    time: str(old ? o.newPostTime : o.time),
    editingId: old ? null : typeof o.editingId === 'string' ? o.editingId : null,
  };
}

export const isEditable = (p: Post) => p.status === 'scheduled' || p.status === 'draft';
/** A Google Ads post that "published" without really going out reads "Published (test)". */
export const statusText = (p: Post) => (p.status === 'published' && p.platform === 'Google Ads' && p.deliveryMode !== undefined && p.deliveryMode !== 'live' ? 'Published (test)' : STATUS_LABEL[p.status]);
/** Instagram only allows links in Stories, and only from the app: a published post with a campaign link needs a person to add it. */
export const story = (p: Post): 'due' | 'done' | null =>
  p.platform !== 'Instagram' || p.status !== 'published' || !p.campaignShareUrl ? null : p.storyLinkPostedAt ? 'done' : 'due';

// ───────── Filters (the URL) ─────────

export type StatusFilter = 'all' | PostStatus;
export interface Filters { status: StatusFilter; business: string; platform: '' | PlatformName; q: string }
type Params = Record<string, string | undefined>;

export function parseFilters(p: Params): Filters {
  return {
    status: isStatus(p.status) ? p.status : 'all',
    business: p.business ?? '',
    platform: PLATFORMS.find((n) => PLATFORM_PARAM[n] === p.platform) ?? '',
    q: p.q ?? '',
  };
}
export const isFiltered = (f: Filters) => f.status !== 'all' || f.business !== '' || f.platform !== '' || f.q.trim() !== '';

/** Everything but the status tab: what the tabs count. Search covers the copy and the campaign name. */
export function narrow(list: Post[], f: Pick<Filters, 'business' | 'platform' | 'q'>): Post[] {
  const needle = f.q.trim().toLowerCase();
  return list.filter((p) =>
    (!f.business || p.studioId === f.business) &&
    (!f.platform || p.platform === f.platform) &&
    (!needle || p.copy.toLowerCase().includes(needle) || p.campaign.toLowerCase().includes(needle)));
}
export const applyFilters = (list: Post[], f: Filters) => narrow(list, f).filter((p) => f.status === 'all' || p.status === f.status);

export function statusCounts(list: Post[], f: Pick<Filters, 'business' | 'platform' | 'q'>): Record<StatusFilter, number> {
  const rows = narrow(list, f);
  const n = (s: PostStatus) => rows.filter((p) => p.status === s).length;
  return { all: rows.length, scheduled: n('scheduled'), draft: n('draft'), published: n('published'), failed: n('failed') };
}

/** "{n} posts across {b} businesses · {s} scheduled · {f} failed" (failed hidden at 0); "{n} posts match" while filtering.
 * `oneBusiness` (a business's own planner) drops the "across {b} businesses": "{n} posts · {s} scheduled · {f} failed". */
export function summaryText(all: Post[], shown: Post[], filtered: boolean, oneBusiness = false): string {
  const posts = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'post' : 'posts'}`;
  if (filtered) return `${posts(shown.length)} ${shown.length === 1 ? 'matches' : 'match'}`;
  const b = new Set(all.map((p) => p.studioId)).size;
  const scheduled = all.filter((p) => p.status === 'scheduled').length;
  const failed = all.filter((p) => p.status === 'failed').length;
  return `${posts(all.length)}${oneBusiness ? '' : ` across ${b} ${b === 1 ? 'business' : 'businesses'}`} · ${scheduled} scheduled${failed ? ` · ${failed} failed` : ''}`;
}

export function businessOptions(list: Post[], names: Record<string, string>): { id: string; label: string }[] {
  const ids = [...new Set(list.map((p) => p.studioId))];
  return ids.map((id) => ({ id, label: names[id] || UNKNOWN })).sort((a, b) => a.label.localeCompare(b.label));
}
export const UNKNOWN = 'Unknown business';

// ───────── Order and day groups ─────────

const LOCALE = 'en-GB';
const when = (p: Post) => Date.parse(p.scheduledAt);
/** Whole calendar days from today (0 = today, -1 = yesterday), in `tz` (undefined = the browser's zone). */
const dayDiff = (p: Post, now: Date, tz?: string) => dayNumber(new Date(p.scheduledAt), tz) - dayNumber(now, tz);

type Bucket = 'upcoming' | 'earlier' | 'draft' | 'nodate';
const bucket = (p: Post, now: Date, tz?: string): Bucket => (p.status === 'draft' ? 'draft' : Number.isNaN(when(p)) ? 'nodate' : dayDiff(p, now, tz) >= 0 ? 'upcoming' : 'earlier');
const BUCKET_ORDER: Bucket[] = ['upcoming', 'earlier', 'draft', 'nodate'];

/** Today and later by time ascending, then earlier days newest first, then drafts, then posts with no valid date. */
export function orderPosts(list: Post[], now: Date, tz?: string): Post[] {
  const by = (b: Bucket) => list.filter((p) => bucket(p, now, tz) === b);
  const asc = (a: Post, b: Post) => when(a) - when(b) || a.id.localeCompare(b.id);
  return [
    ...by('upcoming').sort(asc),
    ...by('earlier').sort((a, b) => when(b) - when(a) || a.id.localeCompare(b.id)),
    ...by('draft').sort(asc),
    ...by('nodate').sort((a, b) => a.id.localeCompare(b.id)),
  ];
}

/** "Wed 25 Nov" (+ the year when it isn't this year), as the calendar reads in `tz`. */
export function dayName(d: Date, now: Date, tz?: string): string {
  const parts = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('weekday')} ${g('day')} ${g('month')}${partsIn(d, tz).y !== partsIn(now, tz).y ? ` ${g('year')}` : ''}`;
}

/** "7 Nov". */
export function shortDay(iso: string, tz?: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', timeZone: tz }).format(d);
}

export type Item =
  | { kind: 'divider'; key: string; label: string }
  | { kind: 'label'; key: string; label: string; /** YYYY-MM-DD in the planner's zone, on day groups only (what "Jump to date" looks for). */ day?: string }
  | { kind: 'post'; key: string; post: Post };

/** One page of already-ordered posts → labels and rows. A group that continues from the page before repeats its label. */
export function layout(page: Post[], now: Date, tz?: string): Item[] {
  const out: Item[] = [];
  let last = '';
  let lastBucket: Bucket | '' = '';
  for (const p of page) {
    const b = bucket(p, now, tz);
    const day = b === 'upcoming' || b === 'earlier' ? dayName(new Date(p.scheduledAt), now, tz) : '';
    const key = b === 'draft' ? 'drafts' : b === 'nodate' ? 'nodate' : `${b}:${day}`;
    if (key !== last) {
      if (b === 'earlier' && lastBucket !== 'earlier') out.push({ kind: 'divider', key: `div:${key}`, label: 'Earlier' });
      const label = b === 'draft' ? 'Drafts' : b === 'nodate' ? 'No date' : b === 'earlier' ? day : `${dayDiff(p, now, tz) === 0 ? 'Today · ' : dayDiff(p, now, tz) === 1 ? 'Tomorrow · ' : ''}${day}`;
      out.push({ kind: 'label', key: `label:${key}`, label, day: b === 'upcoming' || b === 'earlier' ? ymdIn(new Date(p.scheduledAt), tz) : undefined });
      last = key;
    }
    lastBucket = b;
    out.push({ kind: 'post', key: p.id, post: p });
  }
  return out;
}

// ───────── A business's own planner: accounts, links, time labels, "Jump to date" ─────────

export type Connected = Record<PlatformName, boolean>;
export interface ChannelRow { kind: string; status?: string }

/**
 * Which platforms a business can post to. Facebook = the business has Meta app credentials; the others need a channel of
 * their kind whose status is `active` (a disconnected or errored channel doesn't count). A row with no status counts as active.
 */
export function connectedFrom(hasMetaApp: boolean, channels: ChannelRow[]): Connected {
  const live = (kind: string) => channels.some((c) => c.kind === kind && (!c.status || c.status === 'active'));
  return { Instagram: live('instagram_meta'), Facebook: hasMetaApp, 'Google Ads': live('google_ads'), 'X (Twitter)': live('x_dm') };
}

/** Where to connect a platform: Facebook is the Meta app in Settings, the other three open their connect sheet on the Channels page. */
const CONNECT_KIND: Partial<Record<PlatformName, string>> = { Instagram: 'instagram_meta', 'Google Ads': 'google_ads', 'X (Twitter)': 'x_dm' };
export const connectHref = (businessId: string, p: PlatformName) =>
  p === 'Facebook' ? `/admin/studios/${businessId}/settings/integrations` : `/admin/studios/${businessId}/channels?connect=${CONNECT_KIND[p]}`;

/** A post's time read out in full ("Scheduled · 09:00"). Drafts have no time, so ''. */
export function timeLabel(p: Post, time: string): string {
  return p.status === 'draft' || !/\d/.test(time) ? '' : `${statusText(p)} · ${time}`;
}

/** The calendar day ("YYYY-MM-DD", in `tz`) a post sits on in the list; '' for drafts (their date is a placeholder) and bad dates. */
export function dayKeyOf(p: Post, tz?: string): string {
  const d = new Date(p.scheduledAt);
  return p.status === 'draft' || Number.isNaN(d.getTime()) ? '' : ymdIn(d, tz);
}

/** The days that have a post, for the dots in "Jump to date". */
export const postDays = (list: Post[], tz?: string): string[] => [...new Set(list.map((p) => dayKeyOf(p, tz)).filter(Boolean))];

/** The page (1-based) where a day's group starts in an already-ordered list; 0 when no post is on that day. */
export function pageOfDay(ordered: Post[], day: string, tz?: string, size = PAGE_SIZE): number {
  const i = ordered.findIndex((p) => dayKeyOf(p, tz) === day);
  return i < 0 ? 0 : Math.floor(i / size) + 1;
}
