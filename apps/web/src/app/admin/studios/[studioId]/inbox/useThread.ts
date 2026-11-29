'use client';

// The open chat's messages. What this browser is sending, or couldn't send, is kept per chat, so a failed message is still
// there (with Retry) after you've looked at another chat.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/toast';
import { ApiError, api } from '@/lib/api';
import type { Attachment, Message } from '@/lib/types';
import { MESSAGES_PAGE, mergeMessages } from './logic';
import type { ThreadMessage } from './model';

const LATEST = 50;
let seq = 0;

export function useThread(studioId: string, conversationId: string, { meId, onRead, onSent }: { meId: string; onRead: (id: string) => void; onSent: (id: string) => void }) {
  const base = `/api/v1/studios/${studioId}/messaging/conversations`;
  const [thread, setThread] = useState<{ id: string; rows: ThreadMessage[]; load: 'loading' | 'ready' | 'error'; hasMore: boolean }>({ id: '', rows: [], load: 'loading', hasMore: false });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [outbox, setOutbox] = useState<Record<string, ThreadMessage[]>>({});
  const [reload, setReload] = useState(0);
  const current = useRef(conversationId);
  current.current = conversationId;
  const handlers = useRef({ onRead, onSent });
  handlers.current = { onRead, onSent };
  const get = useCallback((path: string) => api<{ messages?: ThreadMessage[] }>(path, { cache: 'no-store' }).then((r) => r.messages ?? []), []);

  useEffect(() => {
    if (!conversationId) return;
    setThread({ id: conversationId, rows: [], load: 'loading', hasMore: false });
    get(`${base}/${conversationId}/messages?limit=${MESSAGES_PAGE}`)
      .then((rows) => { if (current.current === conversationId) setThread({ id: conversationId, rows, load: 'ready', hasMore: rows.length >= MESSAGES_PAGE }); })
      .catch(() => { if (current.current === conversationId) setThread({ id: conversationId, rows: [], load: 'error', hasMore: false }); });
    handlers.current.onRead(conversationId); // the unread count clears straight away
    api(`${base}/${conversationId}/read`, { method: 'POST' }).catch(() => undefined);
  }, [base, conversationId, reload, get]);

  const olderRef = useRef(false);
  const loadOlder = useCallback(async () => {
    const oldest = thread.rows[0];
    if (olderRef.current || !thread.hasMore || !oldest) return;
    olderRef.current = true;
    setLoadingOlder(true);
    try {
      const rows = await get(`${base}/${thread.id}/messages?limit=${MESSAGES_PAGE}&before=${encodeURIComponent(oldest.sentAt)}`);
      setThread((t) => (t.id === thread.id ? { ...t, rows: mergeMessages(t.rows, rows), hasMore: rows.length >= MESSAGES_PAGE } : t));
    } catch {
      toast('Couldn’t load earlier messages', 'error');
    } finally {
      olderRef.current = false;
      setLoadingOlder(false);
    }
  }, [base, get, thread]);

  /** New messages and changed ticks, added to what's on screen. */
  const mergeLatest = useCallback(async () => {
    const id = current.current;
    if (!id) return;
    try {
      const rows = await get(`${base}/${id}/messages?limit=${LATEST}`);
      setThread((t) => (t.id === id ? { ...t, rows: mergeMessages(t.rows, rows) } : t));
    } catch { /* the next event tries again */ }
  }, [base, get]);

  const setOut = useCallback((id: string, change: (list: ThreadMessage[]) => ThreadMessage[]) => setOutbox((o) => ({ ...o, [id]: change(o[id] ?? []) })), []);

  const send = useCallback(async (id: string, body: string, attachments: Attachment[]) => {
    const now = new Date().toISOString();
    const temp: ThreadMessage = { id: `local-${++seq}`, conversationId: id, studioId, direction: 'outbound', sourceKind: 'studio_user', sourceUserId: meId, body, attachments, status: 'pending', sentAt: now, createdAt: now, local: 'sending' };
    setOut(id, (list) => [...list, temp]);
    try {
      const saved = await api<Partial<Message> | undefined>(`${base}/${id}/messages`, { method: 'POST', json: { body, attachments } });
      if (saved?.id && saved.status) {
        setOut(id, (list) => list.filter((m) => m.id !== temp.id));
        setThread((t) => (t.id === id ? { ...t, rows: mergeMessages(t.rows, [saved as ThreadMessage]) } : t));
      } else {
        // The API didn't hand the message back: keep ours, marked sent, until the next live update brings the real one.
        setOut(id, (list) => list.filter((m) => m.id !== temp.id));
        setThread((t) => (t.id === id ? { ...t, rows: mergeMessages(t.rows, [{ ...temp, local: undefined, status: 'sent' }]) } : t));
      }
      handlers.current.onSent(id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return; // api() is already sending them to sign in
      setOut(id, (list) => list.map((m) => (m.id === temp.id ? { ...m, local: 'failed', status: 'failed', failureReason: e instanceof Error ? e.message : '' } : m)));
    }
  }, [base, meId, setOut, studioId]);

  /** Send the same words and files again. A message that never left this browser is replaced; the API's own record stays. */
  const retry = useCallback((m: ThreadMessage) => {
    if (m.local) setOut(m.conversationId, (list) => list.filter((x) => x.id !== m.id));
    void send(m.conversationId, m.body, m.attachments ?? []);
  }, [send, setOut]);

  const deleteForEveryone = useCallback(async (m: ThreadMessage) => {
    const yes = await confirmDialog({ title: 'Delete this message for everyone?', message: 'This cannot be undone and only works within WhatsApp’s own time window.', confirmLabel: 'Delete', tone: 'danger', destructive: true });
    if (!yes) return;
    try {
      await api(`${base}/${m.conversationId}/messages/${m.id}`, { method: 'DELETE' });
      setThread((t) => ({ ...t, rows: t.rows.map((x) => (x.id === m.id ? { ...x, deletedAt: new Date().toISOString(), body: '', attachments: [] } : x)) }));
      handlers.current.onSent(m.conversationId);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Couldn’t delete the message', 'error');
    }
  }, [base]);

  const fresh = thread.id === conversationId;
  const messages = useMemo(() => (fresh ? mergeMessages(thread.rows, outbox[conversationId] ?? []) : []), [fresh, thread.rows, outbox, conversationId]);

  return {
    conversationId, messages, load: fresh ? thread.load : ('loading' as const), hasMore: fresh && thread.hasMore, loadingOlder,
    loadOlder, mergeLatest, send, retry, deleteForEveryone, reload: () => setReload((n) => n + 1),
  };
}
export type Thread = ReturnType<typeof useThread>;
