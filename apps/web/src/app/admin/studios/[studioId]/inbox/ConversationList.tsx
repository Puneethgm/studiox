'use client';

// The left column: search, "New conversation", the channel and status filters, the text tabs and the rows.

import Link from 'next/link';
import { ChevronDown, LayoutGrid, Search, SquarePen, Star, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { KindLogo } from '@/app/admin/studios/[studioId]/channels/KindLogo';
import { Button, buttonClass } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { Tabs } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import type { ChannelKind } from '@/lib/types';
import { ConversationRow } from './ConversationRow';
import { STATUSES, VIEWS, channelOptionLabel, ownerFirstName, sortKinds } from './logic';
import type { InboxParams, Teammate } from './model';
import type { Conversations } from './useConversations';

const PILL = 'inline-flex h-7 max-w-[170px] items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-white px-3 text-[14px] text-site-ink2 transition-colors hover:border-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25';

export function ConversationList({ studioId, params, setParams, query, setQuery, data, users, connectedKinds, live, onOpen, onNew, className }: {
  studioId: string; params: InboxParams; setParams: (patch: Partial<InboxParams>) => void; query: string; setQuery: (q: string) => void;
  data: Conversations; users: Teammate[];
  /** Connected channels, or null while unknown (or not allowed to see Channels). */
  connectedKinds: ChannelKind[] | null;
  live: boolean; onOpen: (id: string) => void; onNew: () => void; className?: string;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  // A selection belongs to the list you made it in.
  useEffect(() => setPicked([]), [params.view, params.channel, params.status]);
  const visible = new Set(data.shown.map((c) => c.id));
  const selection = picked.filter((id) => visible.has(id));
  const selecting = selection.length > 0;
  const allStarred = selecting && selection.every((id) => data.shown.find((c) => c.id === id)?.isStarred);

  const kinds = sortKinds([...(connectedKinds ?? []), ...data.seen, ...(params.channel ? [params.channel] : [])]);
  const filtering = !!params.channel || params.status !== 'open' || params.view !== 'all' || !!query.trim();
  const clear = () => { setQuery(''); setParams({ channel: '', status: 'open', view: 'all', q: '' }); };

  async function removeSelected() {
    const gone = await data.remove(selection);
    setPicked((now) => now.filter((id) => !gone.includes(id)));
    if (gone.includes(params.conversationId)) setParams({ conversationId: '' });
  }

  const noChannels = connectedKinds?.length === 0 && data.rows.length === 0 && data.escalated.length === 0 && !filtering;
  const stillLooking = data.load === 'loading' || (data.shown.length === 0 && data.hasMore);

  return (
    <aside aria-label="Conversations" className={cn('w-full shrink-0 flex-col border-r border-[var(--border-default)] bg-white sm:w-80', className)}>
      <div className="flex items-center gap-2 px-3 pt-3">
        <TextField type="search" fieldSize="sm" aria-label="Search conversations" placeholder="Search conversations" shellClassName="min-w-0 flex-1 rounded-full"
          prefix={<Search className="ml-3 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />} value={query} onChange={(e) => setQuery(e.target.value)} />
        <IconButton label="New conversation" onClick={onNew} className="rounded-[10px] border border-[var(--border-default)] bg-white"><SquarePen /></IconButton>
      </div>

      {/* The filters, or (only while something is ticked) what to do with the ticked chats. Same height, so rows don't jump. */}
      <div className="flex h-[76px] shrink-0 flex-col justify-end border-b border-[var(--border-default)]">
        {selecting ? (
          <div role="toolbar" aria-label="Selected conversations" className="flex h-full items-center gap-1 px-3">
            <span className="mr-auto text-[14px] font-medium text-site-ink2" aria-live="polite">{selection.length} selected</span>
            <Button variant="ghost" size="sm" leftIcon={<Star className={cn('h-4 w-4', allStarred && 'fill-amber-500 text-amber-500')} />}
              onClick={() => void data.star(selection, !allStarred, new Map(data.shown.map((c) => [c.id, c.isStarred])))}>{allStarred ? 'Unstar' : 'Star'}</Button>
            <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 hover:text-red-700" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => void removeSelected()}>Delete</Button>
            <IconButton label="Clear selection" onClick={() => setPicked([])}><X /></IconButton>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 px-3">
              <Menu label="Channel" align="start"
                trigger={<button type="button" aria-label={`Channel: ${params.channel ? channelOptionLabel(params.channel, kinds) : 'All channels'}`} className={PILL}>
                  {params.channel && <KindLogo kind={params.channel} size={14} />}
                  <span className="truncate">{params.channel ? channelOptionLabel(params.channel, kinds) : 'All channels'}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-site-ink/50" aria-hidden="true" />
                </button>}
                items={[
                  { key: 'all', label: 'All channels', icon: <LayoutGrid />, checked: !params.channel, onSelect: () => setParams({ channel: '' }) },
                  ...kinds.map((k) => ({ key: k, label: channelOptionLabel(k, kinds), icon: <KindLogo kind={k} size={16} />, checked: params.channel === k, onSelect: () => setParams({ channel: k }) })),
                ]} />
              <Menu label="Status" align="start"
                trigger={<button type="button" aria-label={`Status: ${STATUSES.find((s) => s.key === params.status)!.label}`} className={PILL}>
                  {STATUSES.find((s) => s.key === params.status)!.label}<ChevronDown className="h-3.5 w-3.5 text-site-ink/50" aria-hidden="true" />
                </button>}
                items={STATUSES.map((s) => ({ key: s.key, label: s.label, checked: params.status === s.key, onSelect: () => setParams({ status: s.key }) }))} />
            </div>
            <Tabs variant="text" label="Show" className="mt-1.5 border-b-0 px-[11px]" value={params.view} onChange={(view) => setParams({ view })}
              items={VIEWS.map((v) => ({
                key: v.key,
                label: <>{v.label}{v.key === 'escalated' && data.counts.escalated > 0
                  ? <span className="grid h-4 min-w-4 place-items-center rounded-full bg-site-blush px-1 text-[12px] font-medium leading-none tabular-nums text-rose-900">{data.counts.escalated}</span>
                  : <span className="text-[12px] tabular-nums text-site-ink/50">{data.load === 'ready' ? (data.counts[v.key] > 999 ? '999+' : data.counts[v.key]) : ''}</span>}</>,
              }))} />
          </>
        )}
      </div>

      {!live && <p role="status" className="border-b border-[var(--border-default)] px-3 py-1 text-[13px] text-site-ink/55">Reconnecting…</p>}

      <div className="min-h-0 flex-1 overflow-y-auto thin-scrollbar" onScroll={(e) => { const el = e.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight < 200 && data.hasMore) void data.loadMore(); }}>
        {data.load === 'error' ? (
          <ErrorState compact title="Couldn’t load conversations" error={new Error('The conversation list request failed.')} onRetry={data.retry} />
        ) : data.shown.length > 0 ? (
          <ul>
            {data.shown.map((c) => (
              <ConversationRow key={c.id} c={c} owner={ownerFirstName(c.assignedTo, users)} open={params.conversationId === c.id}
                checked={selection.includes(c.id)} selecting={selecting}
                onOpen={() => onOpen(c.id)}
                onCheck={(on) => setPicked((now) => (on ? [...now, c.id] : now.filter((id) => id !== c.id)))}
                onStar={() => void data.star([c.id], !c.isStarred, new Map([[c.id, c.isStarred]]))} />
            ))}
          </ul>
        ) : stillLooking ? (
          <RowSkeletons />
        ) : (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <p className="max-w-[240px] text-[14px] leading-5 text-site-ink/65">
              {noChannels ? 'Connect a channel to start getting messages here.'
                : params.view === 'escalated' && !query.trim() ? 'Nothing is escalated. When a decision tree hands a chat to a person, it shows up here.'
                  : 'No conversations here.'}
            </p>
            {noChannels ? <Link href={`/admin/studios/${studioId}/channels`} className={buttonClass('primary', 'sm')}>Go to Channels</Link>
              : filtering && !(params.view === 'escalated' && !query.trim() && !params.channel) ? <Button variant="secondary" size="sm" onClick={clear}>Clear filters</Button> : null}
          </div>
        )}
        {data.loadingMore && data.shown.length > 0 && (
          <div className="flex justify-center py-3" role="status" aria-label="Loading more conversations"><span className="h-4 w-4 animate-spin rounded-full border-2 border-site-ink/15 border-t-site-ink motion-reduce:animate-none" /></div>
        )}
      </div>
    </aside>
  );
}

export function RowSkeletons({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-[72px] items-start gap-3 border-b border-[var(--border-default)] p-3">
          <span className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-site-ink/[0.07] motion-reduce:animate-none" />
          <span className="flex-1 space-y-2 pt-1">
            <span className="block h-3 w-1/2 animate-pulse rounded-full bg-site-ink/[0.07] motion-reduce:animate-none" />
            <span className="block h-3 w-4/5 animate-pulse rounded-full bg-site-ink/[0.05] motion-reduce:animate-none" />
            <span className="block h-3 w-16 animate-pulse rounded-full bg-site-ink/[0.05] motion-reduce:animate-none" />
          </span>
        </div>
      ))}
    </div>
  );
}
