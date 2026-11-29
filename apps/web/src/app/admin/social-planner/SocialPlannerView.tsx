'use client';

// Every social post on the platform, in one card, grouped by day: status tabs, business, platform and search on top;
// 25 posts per page; a "New post" sheet for writing one for a chosen business. Filters live in the URL
// (?status=&business=&platform=&q=&page=). Posts are filtered in the browser (see page.tsx) and refreshed
// silently every 10 s, merged so the page, scroll position and an open menu stay put.
//
// With a `business` the same view is that one business's planner (spec 23): the posts come from its own endpoint, there is no
// Business column or filter, the sheet is fixed to the business, an Accounts strip shows what it can post to, "Jump to date"
// sits in the toolbar, and times follow the business's time zone.

import { Check, Copy, ExternalLink, Info, Megaphone, Pencil, Play, Plug, Plus, Search, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { BrandLogo, type BrandName } from '@/components/site/BrandLogo';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Combobox } from '@/components/ui/Combobox';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { TextField } from '@/components/ui/Field';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Input } from '@/components/ui/Input';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { isMockMode } from '@/lib/mock/mockFetch';
import { loadDraft } from '@/lib/sessionGuard';
import { AccountsStrip } from './AccountsStrip';
import { JumpToDate } from './JumpToDate';
import { ListSkeleton } from './ListSkeleton';
import { PostSheet, draftKeyFor, type Load, type SheetMode, type SheetScope } from './PostSheet';
import {
  PAGE_SIZE, PLATFORMS, normalizeDraft, PLATFORM_PARAM, PLATFORM_SHORT, UNKNOWN, applyFilters, businessOptions, connectedFrom, isEditable, isFiltered, lastPage, layout,
  orderPosts, pageOfDay, parseFilters, parsePage, parsePosts, postDays, shortDay, statusCounts, statusText, story, summaryText, timeLabel,
  type ChannelRow, type PlatformName, type Post, type PostStatus, type StatusFilter,
} from './data';
import { formatTimeIn, zoneLabel } from './zone';

const ALL = { id: '', label: 'All businesses', tile: false };
const LOGO: Record<PlatformName, BrandName> = { Instagram: 'Instagram', Facebook: 'Facebook', 'Google Ads': 'Google Ads', 'X (Twitter)': 'X' };
const TONE: Record<PostStatus, BadgeTone> = { scheduled: 'butter', draft: 'sand', published: 'mint', failed: 'blush' };

// 1280px+: time, logo, business · campaign, copy, thumbnail, status, menu. 1024–1279px: no thumbnail, no campaign name.
// Below 1024px each post is a stacked item (time, logo, status, menu; then business · campaign; then the copy).
const COLS = 'lg:grid-cols-[56px_28px_minmax(0,1.3fr)_minmax(0,1.6fr)_112px_40px] xl:grid-cols-[64px_28px_minmax(0,1.4fr)_minmax(0,1.7fr)_44px_120px_40px]';

/** Put a filter in the address without asking the server for the page again. State must be null: Next only syncs useSearchParams for those calls. */
function setParams(patch: Record<string, string | null>, keepPage = false) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(patch)) { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); }
  if (!keepPage) url.searchParams.delete('page');
  window.history.replaceState(null, '', url);
}

/** New list in, same objects out for rows that didn't change, and the same array if nothing did: a poll then re-renders nothing. */
function merge(prev: Post[], next: Post[]): Post[] {
  const old = new Map(prev.map((p) => [p.id, p]));
  const out = next.map((p) => { const o = old.get(p.id); return o && JSON.stringify(o) === JSON.stringify(p) ? o : p; });
  return out.length === prev.length && out.every((p, i) => p === prev[i]) ? prev : out;
}

/** What the page knows about the business whose planner this is. `channels` null = the lookup failed. `tz` is a valid IANA zone, or undefined for the browser's. */
export interface BusinessScope {
  id: string; name: string; logoUrl?: string; tz?: string;
  /** Facebook: the business has Meta app credentials. */
  hasMetaApp: boolean;
  channels: ChannelRow[] | null;
  /** A super admin sees a grey line when the business has the planner switched off. */
  off?: boolean;
}

interface Props { initialPosts: Post[]; loadError: string | null; demo: string; businesses: { id: string; name: string }[]; names: Record<string, string>; business?: BusinessScope }

export function SocialPlannerView({ initialPosts, loadError, demo, businesses, names, business }: Props) {
  const router = useRouter();
  const sp = useSearchParams();
  const tz = business?.tz;
  const f = useMemo(() => ({ ...parseFilters(Object.fromEntries(sp)), ...(business ? { business: '' } : {}) }), [sp, business]);
  const [posts, setPosts] = useState(initialPosts);
  const [now, setNow] = useState<Date | null>(null); // the browser's clock; the list waits for it (server and browser may differ)
  const [sheet, setSheet] = useState<SheetMode | null>(null);
  const [text, setText] = useState(f.q);
  const [copyUrl, setCopyUrl] = useState<string | null>(null);
  const [marking, setMarking] = useState<Set<string>>(new Set());
  const [accounts, setAccounts] = useState<{ channels: ChannelRow[] | null; status: Load }>({ channels: business?.channels ?? null, status: business ? (business.channels ? 'ready' : 'error') : 'idle' });
  const [jump, setJump] = useState<{ day: string; page: number } | null>(null);
  const busy = useRef(0); // dialogs we are waiting on: the poll stays quiet while > 0
  const paused = useRef(false);
  paused.current = sheet !== null || copyUrl !== null;

  const query = demo ? `?demo=${demo}` : '';
  const businessId = business?.id;
  const refetch = useCallback(async () => {
    try {
      const parsed = parsePosts(await api<unknown>(`/api/v1/studios/${businessId ?? 'global'}/social-posts${query}`), businessId);
      if (parsed) { setPosts((prev) => merge(prev, parsed)); setNow(new Date()); }
    } catch { /* silent: the next tick tries again */ }
  }, [query, businessId]);

  // Browser clock, a draft left behind by an expired session, and the 10 s refresh.
  useEffect(() => {
    setNow(new Date());
    const d = normalizeDraft(loadDraft<unknown>(draftKeyFor(businessId)));
    if (d) setSheet({ kind: 'restore', draft: d });
    // Demo only: the server's in-memory posts and the browser's are two copies, so the page asks the browser's once, up front.
    if (businessId && isMockMode()) void refetch();
    const t = setInterval(() => { if (!document.hidden && !paused.current && busy.current === 0) void refetch(); }, 10000);
    return () => clearInterval(t);
  }, [refetch, businessId]);
  useEffect(() => { if (!loadError) setPosts(initialPosts); }, [loadError, initialPosts]); // after "Try again"

  // Debounced search → URL.
  useEffect(() => {
    const t = setTimeout(() => {
      if (text.trim() !== (new URL(window.location.href).searchParams.get('q') ?? '')) setParams({ q: text.trim() || null });
    }, 350);
    return () => clearTimeout(t);
  }, [text]);

  // The Accounts strip and the sheet's platforms: what this business can post to right now.
  const retryAccounts = useCallback(async () => {
    if (!businessId) return;
    setAccounts((a) => ({ ...a, status: 'loading' }));
    try {
      const r = await api<{ channels?: ChannelRow[] }>(`/api/v1/studios/${businessId}/messaging/channels`);
      setAccounts(Array.isArray(r?.channels) ? { channels: r.channels, status: 'ready' } : { channels: null, status: 'error' });
    } catch { setAccounts({ channels: null, status: 'error' }); }
  }, [businessId]);
  const connected = useMemo(() => (business && accounts.channels ? connectedFrom(business.hasMetaApp, accounts.channels) : null), [business, accounts.channels]);
  const scope: SheetScope | undefined = business ? { id: business.id, name: business.name, logoUrl: business.logoUrl, timeZone: tz, connected, channelStatus: accounts.status, onRetryChannels: () => void retryAccounts() } : undefined;

  const filtered = useMemo(() => applyFilters(posts, f), [posts, f]);
  const counts = useMemo(() => statusCounts(posts, f), [posts, f]);
  const bizItems = useMemo(() => [ALL, ...businessOptions(posts, names)], [posts, names]);
  const page = Math.min(parsePage(sp.get('page') ?? undefined) ?? 1, lastPage(filtered.length));
  const items = useMemo(() => (now ? layout(orderPosts(filtered, now, tz).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), now, tz) : []), [filtered, now, page, tz]);
  const filtering = isFiltered(f);
  const nameOf = (p: Post) => names[p.studioId] || UNKNOWN;

  // "Jump to date": go to the page where that day's group starts, then scroll to its label.
  const days = useMemo(() => postDays(filtered, tz), [filtered, tz]);
  function jumpTo(day: string) {
    if (!now) return;
    const target = pageOfDay(orderPosts(filtered, now, tz), day, tz);
    if (!target) return;
    if (target !== page) setParams({ page: target > 1 ? String(target) : null }, true);
    setJump({ day, page: target });
  }
  useEffect(() => {
    if (!jump || jump.page !== page) return;
    document.getElementById(`day-${jump.day}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setJump(null);
  }, [jump, page, items]);

  function clearFilters() { setText(''); setParams({ status: null, business: null, platform: null, q: null }); }

  async function copyLink(url: string) {
    try { await navigator.clipboard.writeText(url); toast('Link copied'); }
    catch { setCopyUrl(url); } // no clipboard access: show the link, selected, to copy by hand
  }

  async function markPosted(p: Post) {
    setMarking((s) => new Set(s).add(p.id));
    try {
      await api(`/api/v1/studios/${p.studioId}/social-posts/${p.id}/story-link-posted`, { method: 'POST' });
      setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, storyLinkPostedAt: new Date().toISOString() } : x)));
      void refetch();
    } catch { toast('Couldn’t save. Try again.', 'error'); }
    finally { setMarking((s) => { const n = new Set(s); n.delete(p.id); return n; }); }
  }

  async function remove(p: Post) {
    busy.current++;
    try {
      if (!(await confirmDialog({ title: 'Delete this post?', message: 'It will be removed from the queue.', confirmLabel: 'Delete', destructive: true, icon: Trash2 }))) return;
      await api(`/api/v1/studios/${p.studioId}/social-posts/${p.id}`, { method: 'DELETE' });
      setPosts((prev) => prev.filter((x) => x.id !== p.id));
      toast('Post deleted');
      void refetch();
    } catch { toast('Couldn’t delete the post. Try again.', 'error'); }
    finally { busy.current--; }
  }

  const menuFor = (p: Post): MenuItem[] => [
    ...(isEditable(p) ? [{ key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => setSheet({ kind: 'edit', post: p }) }] : []),
    { key: 'dup', label: 'Duplicate as draft', icon: <Copy />, onSelect: () => setSheet({ kind: 'duplicate', post: p }) },
    ...(p.campaignShareUrl ? [{ key: 'open', label: 'Open campaign page', icon: <ExternalLink />, href: p.campaignShareUrl, newTab: true }] : []),
    ...(business ? [] : [{ key: 'channels', label: 'Business channels', icon: <Plug />, href: `/admin/studios/${p.studioId}/channels` }]),
    { key: 'sep', separator: true as const },
    { key: 'del', label: 'Delete', icon: <Trash2 />, tone: 'danger' as const, onSelect: () => void remove(p) },
  ];

  const newPost = (
    <Button onClick={() => setSheet({ kind: 'new' })} aria-label="New post" leftIcon={<Plus className="h-[18px] w-[18px]" />} className="px-2.5 sm:px-4">
      <span className="hidden sm:inline">New post</span>
    </Button>
  );

  return (
    <div className="space-y-6 pb-4">
      <HeaderActions>{newPost}</HeaderActions>

      {business?.off && <p className="rounded-[12px] bg-site-ink/[.05] px-4 py-2.5 text-[14px] text-site-ink/70">Social planner is off for this business, so its team can’t see this page.</p>}

      {business ? (
        <div className={cn('px-2', business.off ? 'pt-0' : 'pt-6')}>
          <p className="text-[14px] leading-5 text-site-ink/60">Write posts, schedule them and see what’s gone out.</p>
          {!loadError && <p className="mt-1 text-[15px] leading-6 text-site-ink/70">{summaryText(posts, filtered, filtering, true)}</p>}
        </div>
      ) : !loadError && <p className="px-2 pt-6 text-[15px] leading-6 text-site-ink/70">{summaryText(posts, filtered, filtering)}</p>}

      <Card noPadding>
        {business && <AccountsStrip businessId={business.id} connected={connected} status={accounts.status} onRetry={() => void retryAccounts()} />}
        {loadError ? (
          <ErrorState compact title="Couldn’t load the posts" error={new Error(loadError)} onRetry={() => router.refresh()} />
        ) : posts.length === 0 ? (
          <EmptyState
            icon={<SiteIcon icon={Megaphone} className="h-9 w-9 dark:text-zinc-100" />}
            title="No posts yet."
            description={business ? 'Write a post and schedule it, or save it as a draft.' : 'Write a post for a business and schedule it, or save it as a draft.'}
            action={<Button onClick={() => setSheet({ kind: 'new' })} leftIcon={<Plus className="h-4 w-4" />}>New post</Button>}
          />
        ) : (
          <>
            {/* Toolbar */}
            <div className="space-y-2.5 p-4">
              <Tabs<StatusFilter>
                size="lg" label="Post status" value={f.status} onChange={(k) => setParams({ status: k === 'all' ? null : k })}
                items={[
                  { key: 'all', label: 'All', count: counts.all },
                  { key: 'scheduled', label: 'Scheduled', count: counts.scheduled },
                  { key: 'draft', label: 'Drafts', count: counts.draft },
                  { key: 'published', label: 'Published', count: counts.published },
                  { key: 'failed', label: 'Failed', count: counts.failed },
                ]}
              />
              <div className="flex flex-wrap items-center gap-2.5">
                {!business && <Combobox size="toolbar" className="h-11 text-[15px] max-sm:w-full" label="Business" items={bizItems} value={f.business} searchPlaceholder="Search businesses" onChange={(id) => setParams({ business: id || null })} />}
                <Select aria-label="Platform" fieldSize="lg" className="w-auto min-w-[168px] text-[15px] font-medium max-sm:w-full" value={f.platform ? PLATFORM_PARAM[f.platform] : ''} onChange={(e) => setParams({ platform: e.target.value || null })}>
                  <option value="">All platforms</option>
                  {PLATFORMS.map((n) => <option key={n} value={PLATFORM_PARAM[n]}>{PLATFORM_SHORT[n]}</option>)}
                </Select>
                {business && <JumpToDate days={days} tz={tz} onPick={jumpTo} />}
                {filtering && <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>}
                <TextField
                  type="search" aria-label="Search posts" placeholder="Search posts" fieldSize="lg" shellClassName="w-full text-[15px] sm:ml-auto sm:w-[260px]"
                  prefix={<Search className="ml-3.5 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />} value={text} onChange={(e) => setText(e.target.value)}
                />
              </div>
            </div>

            {/* List */}
            <div className="border-t border-[var(--border-default)]">
              {!now ? (
                <ListSkeleton />
              ) : items.length === 0 ? (
                <EmptyState
                  title="No posts match these filters."
                  description="Try a different search, or clear the filters."
                  action={filtering ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
                />
              ) : (
                <ul>
                  {items.map((it) => it.kind === 'divider' ? (
                    <li key={it.key} className="px-4 pb-1.5 pt-5 text-[15px] font-medium text-site-ink2">{it.label}</li>
                  ) : it.kind === 'label' ? (
                    <li key={it.key} id={it.day ? `day-${it.day}` : undefined} className="scroll-mt-24 px-4 pb-1.5 pt-4 text-[15px] text-site-ink/60">
                      {business && it.day ? <Tooltip label={`Times are in ${zoneLabel(tz)}`}><span>{it.label}</span></Tooltip> : it.label}
                    </li>
                  ) : (
                    <Row
                      key={it.key} post={it.post} business={nameOf(it.post)} menu={menuFor(it.post)} marking={marking.has(it.post.id)}
                      onCopy={copyLink} onMark={markPosted} scoped={!!business} tz={tz}
                    />
                  ))}
                </ul>
              )}
            </div>

            {now && items.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={filtered.length} pageSize={PAGE_SIZE} page={page} /></div>}
          </>
        )}
      </Card>

      {sheet && <PostSheet mode={sheet} businesses={businesses} names={names} scope={scope} onClose={() => setSheet(null)} onSaved={() => void refetch()} />}

      {/* Fallback when the browser won't copy: the link, selected, ready for Ctrl/⌘+C. */}
      <Dialog open={copyUrl !== null} onClose={() => setCopyUrl(null)} label="Copy link" widthClassName="max-w-[520px]">
        <DialogHeader title="Copy this link" onClose={() => setCopyUrl(null)} />
        <div className="space-y-3 px-6 py-5">
          <Input readOnly aria-label="Campaign link" className="font-mono text-[13px]" value={copyUrl ?? ''} autoFocus onFocus={(e) => e.currentTarget.select()} />
          <p className="text-[14px] text-site-ink/60">Your browser blocked copying. Press Ctrl+C (⌘C on a Mac) to copy it.</p>
        </div>
      </Dialog>
    </div>
  );
}

/** One line of text that truncates, with the full text in a tooltip. */
function Clip({ text, className, children }: { text: string; className?: string; children?: React.ReactNode }) {
  return <Tooltip label={text}><span className={cn('block truncate', className)}>{children ?? text}</span></Tooltip>;
}

function Thumb({ url }: { url: string }) {
  const [bad, setBad] = useState(false);
  if (bad) return null;
  const video = /\.(mp4|mov)(\?|$)/i.test(url);
  return (
    <span className="relative block h-10 w-10 overflow-hidden rounded-[10px] bg-site-ink/[.06]">
      {video ? (
        <>
          <video src={`${url}#t=0.1`} muted preload="metadata" onError={() => setBad(true)} className="h-full w-full object-cover" />
          <span className="absolute inset-0 grid place-items-center bg-black/25"><Play className="h-3.5 w-3.5 text-white" fill="currentColor" aria-label="Video" /></span>
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" onError={() => setBad(true)} className="h-full w-full object-cover" />
      )}
    </span>
  );
}

function Row({ post: p, business, menu, marking, onCopy, onMark, scoped, tz }: {
  post: Post; business: string; menu: MenuItem[]; marking: boolean; onCopy: (url: string) => void; onMark: (p: Post) => void;
  /** A business's own planner: no Business column (its campaign takes the place), the time reads in `tz`. */
  scoped: boolean; tz?: string;
}) {
  const reminder = story(p);
  const time = formatTimeIn(p.scheduledAt, tz);
  const timeCell = <span className="order-1 w-14 shrink-0 tabular-nums text-site-ink2 lg:order-none lg:w-auto">{p.status === 'draft' ? '—' : time}</span>;
  const full = scoped ? timeLabel(p, time) : ''; // "Scheduled · 09:00": the status pill already says it, so it is the time's tooltip
  return (
    <li className="border-b border-[var(--border-default)] last:border-b-0">
      <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-[15px] transition-colors hover:bg-site-ink/[.03] lg:grid lg:min-h-[60px] lg:gap-x-4 lg:py-2', COLS)}>
        {full ? <Tooltip label={full}>{timeCell}</Tooltip> : timeCell}

        <Tooltip label={PLATFORM_SHORT[p.platform]}>
          <span className="order-2 inline-flex lg:order-none"><BrandLogo name={LOGO[p.platform]} size={22} /></span>
        </Tooltip>

        {scoped ? (
          p.campaign ? <div className="order-5 min-w-0 basis-full lg:order-none lg:basis-auto"><Clip text={p.campaign} className="font-medium text-site-ink2" /></div> : <div className="hidden lg:block" />
        ) : (
          <div className="order-5 flex min-w-0 basis-full items-center gap-2.5 lg:order-none lg:basis-auto">
            <InitialsTile name={business} className="h-7 w-7 rounded-[8px] text-[12px]" />
            <Clip text={p.campaign ? `${business} · ${p.campaign}` : business} className="font-medium text-site-ink2">
              {business}
              {p.campaign && <span className="font-normal text-site-ink/60 lg:max-xl:hidden"> · {p.campaign}</span>}
            </Clip>
          </div>
        )}

        <div className="order-6 min-w-0 basis-full text-[15px] lg:order-none lg:basis-auto">
          {p.copy.trim() ? (
            <>
              <span className="line-clamp-2 text-site-ink/75 lg:hidden">{p.copy}</span>
              <span className="hidden lg:block"><Clip text={p.copy} className="text-site-ink/75" /></span>
            </>
          ) : <span className="italic text-site-ink/45">No copy yet</span>}
        </div>

        <div className="hidden xl:block">{p.mediaUrl && <Thumb url={p.mediaUrl} />}</div>

        <div className="order-3 ml-auto lg:order-none lg:ml-0">
          <Badge tone={TONE[p.status]} className="h-6 px-3 text-[13px]">{statusText(p)}</Badge>
        </div>

        <div className="order-4 flex justify-end lg:order-none"><Menu label={scoped ? `Actions for the ${PLATFORM_SHORT[p.platform]} post` : `Actions for ${business}’s ${PLATFORM_SHORT[p.platform]} post`} items={menu} /></div>
      </div>

      {reminder && (
        <div className="px-4 pb-3 lg:pl-[88px] xl:pl-[96px]">
          {reminder === 'due' ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] bg-site-sand/70 px-3 py-2 text-[14px] text-site-ink2">
              <Tooltip label="Instagram only allows links in Stories, and only from the Instagram app.">
                <span className="inline-flex"><Info className="h-4 w-4 text-site-ink/60" aria-label="Why a person has to do this" /></span>
              </Tooltip>
              <span className="min-w-0 flex-1 basis-[200px]">Add the link as an Instagram Story</span>
              <Button size="sm" variant="secondary" leftIcon={<Copy className="h-3.5 w-3.5" />} onClick={() => onCopy(p.campaignShareUrl!)}>Copy link</Button>
              <Button size="sm" variant="secondary" loading={marking} leftIcon={<Check className="h-3.5 w-3.5" />} onClick={() => onMark(p)}>{marking ? 'Saving…' : 'Mark as posted'}</Button>
            </div>
          ) : (
            <p className="text-[13px] text-site-ink/60">Story link posted {shortDay(p.storyLinkPostedAt!, tz)}</p>
          )}
        </div>
      )}
    </li>
  );
}
