'use client';

// The Inbox: the four sections in the top bar, and on Conversations the list, the chat and the details panel.
// The view lives in the address (see useInboxParams); data and actions are in the hooks beside this file.

import { useCallback, useEffect, useRef, useState } from 'react';
import { HeaderActionsCenter } from '@/components/HeaderActions';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { ChannelAccount, ChannelKind, Studio } from '@/lib/types';
import { BroadcastsPanel } from './BroadcastsPanel';
import { ChatPane } from './ChatPane';
import type { Draft } from './Composer';
import { EMPTY_DRAFT } from './Composer';
import { ContactDetailsPanel } from './ContactDetailsPanel';
import { ConversationList } from './ConversationList';
import { InboxTabs } from './InboxTabs';
import { sortKinds, startableKinds } from './logic';
import type { Teammate } from './model';
import { NewConversationDialog } from './NewConversationDialog';
import { QuickRepliesTab } from './QuickRepliesTab';
import { ScheduledTab } from './ScheduledTab';
import { TrackedLinksTab } from './TrackedLinksTab';
import { useConversations, type InitialList } from './useConversations';
import { useInboxParams } from './useInboxParams';
import { useInboxStream } from './useInboxStream';
import { useThread } from './useThread';
import { useTools } from './useTools';

export function InboxLive({ studioId, initial, studio, me }: { studioId: string; initial: InitialList; studio?: Studio; me: { id: string; name: string } }) {
  const [params, setParams] = useInboxParams();

  // The typed search filters at once, and goes to the address (and so to the API) 300ms after you stop.
  const [query, setQuery] = useState(params.q);
  useEffect(() => {
    if (query.trim() === params.q) return;
    const t = setTimeout(() => setParams({ q: query.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only typing re-arms the timer
  }, [query]);

  const data = useConversations(studioId, params, initial, query);
  const users = useTeam(studioId);
  const [connected, channelsFailed] = useConnectedChannels(studioId);
  const openId = params.tab === 'conversations' ? params.conversationId : '';
  const thread = useThread(studioId, openId, { meId: me.id, onRead: (id) => data.patch(id, { unreadCount: 0 }), onSent: (id) => void data.refreshOne(id) });

  const startable = startableKinds(connected ?? []);
  const tools = useTools({ studioId, tab: params.tab, refreshConversations: data.refresh });

  const live = useInboxStream(studioId,
    (event) => {
      if (event.kind !== 'message.status_updated') void data.refreshOne(event.conversationId);
      if (event.conversationId === openId) void thread.mergeLatest();
      if (params.tab === 'scheduled') void tools.fetchJobs();
    },
    () => { void data.refresh(); void thread.mergeLatest(); });

  // A link to Escalated (the shell's toast, say) can arrive while the page is open: read that list again.
  const { fetchEscalated } = data;
  useEffect(() => { if (params.view === 'escalated') void fetchEscalated(); }, [params.view, params.conversationId, fetchEscalated]);

  useTabTitle(`${data.unreadChats ? `(${data.unreadChats}) ` : ''}Inbox · ${studio?.name ?? ''}`);

  // Drafts, one per chat, for as long as the page is open.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const onDraft = useCallback((id: string, change: (d: Draft) => Draft) => setDrafts((all) => ({ ...all, [id]: change(all[id] ?? EMPTY_DRAFT) })), []);

  // Details open by themselves only where there's room for three columns.
  const [details, setDetails] = useState(false);
  useEffect(() => setDetails(window.matchMedia('(min-width: 1280px)').matches), []);

  const [composing, setComposing] = useState(false);
  const close = useCallback(() => setParams({ conversationId: '' }), [setParams]);

  return (
    <div className="flex h-full flex-col overflow-hidden border-x border-b border-[var(--border-default)] bg-white">
      <HeaderActionsCenter>
        <InboxTabs value={params.tab} onChange={(tab) => setParams({ tab })} />
      </HeaderActionsCenter>

      {/* `relative`: below 1280px there is no room for a third column, so Details lies over the chat. */}
      <div className="relative flex min-h-0 flex-1">
        {params.tab === 'conversations' && (
          <>
            <ConversationList studioId={studioId} params={params} setParams={setParams} query={query} setQuery={setQuery} data={data} users={users}
              connectedKinds={connected} live={live} onOpen={(id) => setParams({ conversationId: id })} onNew={() => setComposing(true)}
              className={openId ? 'hidden sm:flex' : 'flex'} />
            <ChatPane studioId={studioId} openId={openId} data={data} thread={thread} users={users} me={me} tools={tools} studio={studio}
              drafts={drafts} onDraft={onDraft} onClose={close} onDeleted={close} detailsOpen={details} onDetails={() => setDetails((d) => !d)}
              className={cn(openId ? 'flex' : 'hidden sm:flex')} />
            {data.selected && details && (
              <ContactDetailsPanel studioId={studioId} conversation={data.selected} onClose={() => setDetails(false)}
                onLeadUpdated={data.leadChanged} onAIToggle={(id, aiEnabled) => data.patch(id, { aiEnabled })} />
            )}
          </>
        )}
        {/* A role that can't read Channels can still schedule: on the channels the chats already use. */}
        {params.tab === 'scheduled' && <ScheduledTab tools={tools} studio={studio} channels={connected ?? (channelsFailed ? sortKinds(data.rows.map((r) => r.channelKind)) : null)} />}
        {params.tab === 'quick-replies' && <QuickRepliesTab tools={tools} />}
        {params.tab === 'links' && <TrackedLinksTab tools={tools} />}
        {params.tab === 'broadcasts' && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <BroadcastsPanel studioId={studioId} />
          </div>
        )}
      </div>

      {composing && (
        <NewConversationDialog studioId={studioId} kinds={startable} preferred={params.channel} onClose={() => setComposing(false)}
          onCreate={async (kind, value) => {
            const created = await data.create(kind, value);
            setComposing(false);
            setQuery('');
            setParams({ view: 'all', status: 'open', q: '', conversationId: created.id });
          }} />
      )}
    </div>
  );
}

/** The business's team, for the owner picker and for signing team messages. */
function useTeam(studioId: string) {
  const [users, setUsers] = useState<Teammate[]>([]);
  useEffect(() => {
    api<{ users?: Teammate[] }>(`/api/v1/studios/${studioId}/users`).then((r) => setUsers(r.users ?? [])).catch(() => setUsers([]));
  }, [studioId]);
  return users;
}

/** The channels connected now (from Channels): [kinds, couldn't read them]. `kinds` is null while loading or after a failure. */
function useConnectedChannels(studioId: string) {
  const [kinds, setKinds] = useState<ChannelKind[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api<{ channels?: ChannelAccount[] }>(`/api/v1/studios/${studioId}/messaging/channels`)
      .then((r) => { setKinds(sortKinds((r.channels ?? []).filter((c) => c.status === 'active').map((c) => c.kind))); setFailed(false); })
      .catch(() => { setKinds(null); setFailed(true); });
  }, [studioId]);
  return [kinds, failed] as const;
}

/** "(3) Inbox · {Business}". Next writes its own title after a navigation, so keep ours in place while the Inbox is open. */
function useTabTitle(title: string) {
  const wanted = useRef(title);
  wanted.current = title;
  useEffect(() => {
    const keep = () => { if (document.title !== wanted.current) document.title = wanted.current; };
    keep();
    const watch = new MutationObserver(keep);
    watch.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, [title]);
}
