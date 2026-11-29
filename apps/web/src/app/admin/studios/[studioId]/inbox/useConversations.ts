'use client';

// The chat lists: the main one (paged), the escalated one, and the open chat even when neither holds it. Every change is
// applied to all three, so a star, an owner or an unread count never disagrees between the list, the header and the panel.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/toast';
import { ApiError, api } from '@/lib/api';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { ChannelKind, Lead } from '@/lib/types';
import { PAGE_SIZE, applyView, belongsInList, countUnread, escalatedPath, listPath, mergePage, upsertConversation } from './logic';
import type { InboxConversation, InboxParams, InboxView } from './model';

interface ListResponse { conversations?: InboxConversation[]; total?: number }
export interface InitialList { conversations: InboxConversation[]; total: number }

const plural = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'conversation' : 'conversations'}`;

export function useConversations(studioId: string, params: InboxParams, initial: InitialList, instantQuery: string) {
  const base = `/api/v1/studios/${studioId}/messaging`;
  const [rows, setRows] = useState<InboxConversation[]>(initial.conversations);
  const [total, setTotal] = useState(initial.total);
  const [escalated, setEscalated] = useState<InboxConversation[]>([]);
  const [pinned, setPinned] = useState<InboxConversation | null>(null);
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>(initial.conversations.length ? 'ready' : 'loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [missing, setMissing] = useState('');
  const [reload, setReload] = useState(0);
  /** Channels seen in any chat, so the channel filter can offer them even while it's narrowed to one. */
  const [seen, setSeen] = useState<ChannelKind[]>(() => [...new Set(initial.conversations.map((c) => c.channelKind))]);
  const live = useRef({ params, rows, total });
  live.current = { params, rows, total };
  const request = useRef(0);
  const filterKey = `${params.channel}|${params.status}|${params.q}`;

  const note = useCallback((list: InboxConversation[]) => {
    setSeen((had) => {
      const next = list.map((c) => c.channelKind).filter((k) => !had.includes(k));
      return next.length ? [...had, ...new Set(next)] : had;
    });
  }, []);

  const get = useCallback(<T,>(path: string) => {
    // Demo mode: ?demo=error on the page fails the list, to show that state.
    const broken = isMockMode() && path.includes('/conversations?') && new URLSearchParams(window.location.search).get('demo') === 'error';
    return api<T>(broken ? `${path}&demo=error` : path, { cache: 'no-store' });
  }, []);

  const fetchEscalated = useCallback(async () => {
    const { params: p } = live.current;
    try {
      const r = await get<ListResponse>(escalatedPath(base, p, p.q));
      const list = r.conversations ?? [];
      setEscalated(list);
      note(list);
    } catch { /* the Escalated tab keeps what it had */ }
  }, [base, get, note]);

  // A change of server filters starts the list again from page 1.
  useEffect(() => {
    const id = ++request.current;
    const p = live.current.params;
    setLoad((s) => (s === 'ready' ? s : 'loading'));
    void (async () => {
      try {
        const r = await get<ListResponse>(listPath(base, p, p.q));
        if (id !== request.current) return;
        const list = r.conversations ?? [];
        setRows(list);
        setTotal(r.total ?? list.length);
        setLoad('ready');
        note(list);
      } catch {
        if (id === request.current) setLoad('error');
      }
    })();
    void fetchEscalated();
  }, [base, filterKey, reload, get, note, fetchEscalated]);

  const loadingRef = useRef(false);
  const loadMore = useCallback(async () => {
    const { rows: have, total: all, params: p } = live.current;
    if (loadingRef.current || have.length >= all) return;
    loadingRef.current = true;
    setLoadingMore(true);
    const id = request.current;
    try {
      const r = await get<ListResponse>(listPath(base, p, p.q, have.length));
      if (id !== request.current) return;
      const more = r.conversations ?? [];
      setRows((now) => mergePage(now, more));
      // A short page is the end, whatever the total said (so we never ask for the same page for ever).
      setTotal(more.length < PAGE_SIZE ? Math.min(r.total ?? 0, have.length + more.length) : r.total ?? all);
      note(more);
    } catch {
      toast('Couldn’t load more conversations', 'error');
    } finally {
      loadingRef.current = false;
      setLoadingMore(false);
    }
  }, [base, get, note]);

  /** Page 1 again, merged in (used when the live connection comes back). Later pages stay. */
  const refresh = useCallback(async () => {
    const p = live.current.params;
    const id = request.current;
    try {
      const r = await get<ListResponse>(listPath(base, p, p.q));
      if (id !== request.current) return;
      setRows((now) => mergePage(now, r.conversations ?? []));
      setTotal(r.total ?? 0);
    } catch { /* the next event tries again */ }
    await fetchEscalated();
  }, [base, get, fetchEscalated]);

  /** Put one chat where it now belongs: in the list, under Escalated, both or neither. */
  const apply = useCallback((conv: InboxConversation) => {
    const p = live.current.params;
    const keep = belongsInList(conv, p) && applyView([conv], 'all', p.q).length === 1;
    const had = live.current.rows.some((c) => c.id === conv.id);
    setRows((now) => upsertConversation(now, conv, keep));
    if (keep !== had) setTotal((t) => Math.max(0, t + (keep ? 1 : -1)));
    setEscalated((now) => upsertConversation(now, conv, !!conv.escalatedAt && (!p.channel || p.channel === conv.channelKind)));
    setPinned((now) => (now?.id === conv.id ? conv : now));
    note([conv]);
  }, [note]);

  const drop = useCallback((ids: string[]) => {
    const gone = new Set(ids);
    const had = live.current.rows.filter((c) => gone.has(c.id)).length;
    setRows((now) => now.filter((c) => !gone.has(c.id)));
    setTotal((t) => Math.max(0, t - had));
    setEscalated((now) => now.filter((c) => !gone.has(c.id)));
    setPinned((now) => (now && gone.has(now.id) ? null : now));
    ids.forEach((id) => unreadById.current.delete(id));
  }, []);

  /** Read one chat again (a live event named it). */
  const refreshOne = useCallback(async (id: string) => {
    try {
      const c = await get<InboxConversation>(`${base}/conversations/${id}`);
      if (c?.id === id) apply(c);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) drop([id]);
    }
  }, [base, get, apply, drop]);

  const patchWhere = useCallback((match: (c: InboxConversation) => boolean, patch: Partial<InboxConversation>) => {
    const change = (c: InboxConversation) => (match(c) ? { ...c, ...patch } : c);
    setRows((now) => now.map(change));
    setEscalated((now) => now.map(change));
    setPinned((now) => (now ? change(now) : now));
  }, []);
  const patch = useCallback((id: string, p: Partial<InboxConversation>) => patchWhere((c) => c.id === id, p), [patchWhere]);

  // ───────── The open chat ─────────
  const openId = params.conversationId;
  const listed = rows.find((c) => c.id === openId) ?? escalated.find((c) => c.id === openId);
  const selected = openId ? listed ?? (pinned?.id === openId ? pinned : undefined) : undefined;
  // Remember it, so it stays open when a filter (or "Mark resolved") takes it out of the list.
  useEffect(() => { if (listed) setPinned(listed); }, [listed]);
  // A link to a chat that isn't in the loaded page: fetch it by id.
  const wanted = openId && !selected && load !== 'loading' ? openId : '';
  useEffect(() => {
    if (!wanted) return;
    let off = false;
    setMissing('');
    get<InboxConversation>(`${base}/conversations/${wanted}`)
      .then((c) => { if (off) return; if (c?.id === wanted) { setPinned(c); note([c]); } else setMissing(wanted); })
      .catch(() => { if (!off) setMissing(wanted); });
    return () => { off = true; };
  }, [wanted, base, get, note]);

  // Unread chats for the browser tab. The API gives no total, so remember every chat any list has shown: narrowing the
  // filters then doesn't lower the number.
  const unreadById = useRef(new Map<string, boolean>());
  const [unreadChats, setUnreadChats] = useState(() => countUnread(initial.conversations));
  useEffect(() => {
    for (const c of [...rows, ...escalated, ...(pinned ? [pinned] : [])]) unreadById.current.set(c.id, c.unreadCount > 0);
    setUnreadChats([...unreadById.current.values()].filter(Boolean).length);
  }, [rows, escalated, pinned]);

  // ───────── Actions ─────────
  const star = useCallback(async (ids: string[], on: boolean, before: Map<string, boolean>) => {
    ids.forEach((id) => patch(id, { isStarred: on }));
    const results = await Promise.allSettled(ids.map((id) => api(`${base}/conversations/${id}/star`, { method: 'POST', json: { starred: on } })));
    const failed = ids.filter((_, i) => results[i]!.status === 'rejected');
    failed.forEach((id) => patch(id, { isStarred: before.get(id) ?? !on }));
    if (failed.length) toast(on ? 'Couldn’t star the conversation' : 'Couldn’t remove the star', 'error');
  }, [base, patch]);

  /** Asks first. Returns the ids that were deleted. */
  const remove = useCallback(async (ids: string[]): Promise<string[]> => {
    if (!ids.length) return [];
    const yes = await confirmDialog({ title: ids.length === 1 ? 'Delete this conversation?' : `Delete ${plural(ids.length)}?`, message: 'This can’t be undone.', confirmLabel: 'Delete', tone: 'danger', destructive: true });
    if (!yes) return [];
    const results = await Promise.allSettled(ids.map((id) => api(`${base}/conversations/${id}`, { method: 'DELETE' })));
    const done = ids.filter((_, i) => results[i]!.status === 'fulfilled');
    drop(done);
    if (done.length < ids.length) toast(`Couldn’t delete ${plural(ids.length - done.length)}`, 'error');
    return done;
  }, [base, drop]);

  const resolve = useCallback(async (conv: InboxConversation) => {
    try {
      await api(`${base}/conversations/${conv.id}/resolve-escalation`, { method: 'POST' });
      apply({ ...conv, escalatedAt: undefined, escalatedReason: undefined });
      setPinned({ ...conv, escalatedAt: undefined, escalatedReason: undefined });
      toast('Marked as resolved');
    } catch {
      toast('Couldn’t mark it resolved. Try again.', 'error');
    }
  }, [base, apply]);

  /** The owner is the lead's: patch it and move every chat of that lead with it. */
  const setOwner = useCallback(async (conv: InboxConversation, owner: string) => {
    const { leadId, assignedTo } = conv;
    if (!leadId) return;
    const mine = (c: InboxConversation) => c.leadId === leadId;
    patchWhere(mine, { assignedTo: owner || undefined });
    try {
      await api<Lead>(`/api/v1/studios/${studioId}/leads/${leadId}`, { method: 'PATCH', json: { assignedTo: owner } });
    } catch {
      patchWhere(mine, { assignedTo });
      toast('Couldn’t change the owner. Try again.', 'error');
    }
  }, [studioId, patchWhere]);

  /** The Details panel saved the lead. */
  const leadChanged = useCallback((lead: Lead) => patchWhere((c) => c.leadId === lead.id, { leadStatus: lead.status, assignedTo: lead.assignedTo || undefined }), [patchWhere]);

  const create = useCallback(async (channelKind: ChannelKind, contactValue: string) => {
    const c = await api<InboxConversation>(`${base}/conversations`, { method: 'POST', json: { channelKind, contactValue } });
    apply(c);
    setPinned(c);
    return c;
  }, [base, apply]);

  const view: InboxView = params.view;
  const shown = useMemo(
    () => (view === 'escalated' ? applyView(escalated, 'all', instantQuery) : applyView(rows, view, instantQuery)),
    [view, escalated, rows, instantQuery],
  );
  const counts: Record<InboxView, number> = useMemo(() => ({
    all: total, unread: countUnread(rows), 'needs-reply': applyView(rows, 'needs-reply', '').length, starred: applyView(rows, 'starred', '').length, escalated: escalated.length,
  }), [total, rows, escalated]);
  const hasMore = view !== 'escalated' && rows.length < total;

  // Unread, Needs reply and Starred are filtered here, so keep loading pages until there's enough to fill the column.
  useEffect(() => {
    if (load === 'ready' && hasMore && !loadingMore && view !== 'all' && shown.length < 12) void loadMore();
  }, [load, hasMore, loadingMore, view, shown.length, loadMore]);

  return {
    base, rows, escalated, shown, counts, hasMore, load, loadingMore, selected, missing: missing === openId ? missing : '', seen,
    unreadChats,
    loadMore, refresh, refreshOne, fetchEscalated, retry: () => setReload((n) => n + 1), patch, star, remove, resolve, setOwner, leadChanged, create,
  };
}
export type Conversations = ReturnType<typeof useConversations>;
