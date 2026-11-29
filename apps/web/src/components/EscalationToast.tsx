'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, X } from 'lucide-react';
import { isMockMode } from '@/lib/mock/mockFetch';

interface EscalationEvent {
  kind: 'conversation.escalated';
  studioId: string;
  conversationId: string;
  reason?: string;
}

const VISIBLE_MS = 10_000; // an action-required alert: long enough to read and reach
const AFTER_HOVER_MS = 4_000;

/** Demo mode has no stream (EventSource bypasses the fetch patch): fire one from the console, or open any page with `?escalate=1`. */
export const MOCK_ESCALATION_EVENT = 'mock:escalation';

/**
 * Live notice for a conversation landing in the Inbox's Escalated view. Mounted once in AppShell, so it shows on every
 * page. Reuses the Inbox's SSE stream, filtered to `conversation.escalated`. Several in a row stack into one toast
 * ("3 conversations escalated"); it stays 10 s, and while hovered. `enabled` is false for staff without the inbox key.
 */
export function EscalationToast({ studioId, enabled = true }: { studioId: string | undefined; enabled?: boolean }) {
  const router = useRouter();
  const [toast, setToast] = useState<{ count: number; last: EscalationEvent } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const arm = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), ms);
  }, []);

  useEffect(() => {
    if (!studioId || !enabled) return;
    const push = (evt: EscalationEvent) => {
      if (evt.studioId !== studioId) return;
      setToast((t) => ({ count: (t?.count ?? 0) + 1, last: evt }));
      arm(VISIBLE_MS);
    };

    if (isMockMode()) {
      const onMock = (e: Event) => push({ kind: 'conversation.escalated', studioId, conversationId: 'conv-4', ...(e as CustomEvent).detail });
      window.addEventListener(MOCK_ESCALATION_EVENT, onMock);
      const auto = new URLSearchParams(window.location.search).has('escalate') ? setTimeout(() => window.dispatchEvent(new CustomEvent(MOCK_ESCALATION_EVENT)), 1200) : undefined;
      return () => {
        window.removeEventListener(MOCK_ESCALATION_EVENT, onMock);
        if (auto) clearTimeout(auto);
        if (timer.current) clearTimeout(timer.current);
      };
    }

    const es = new EventSource(`/api/v1/studios/${studioId}/messaging/stream`, { withCredentials: true });
    es.addEventListener('conversation.escalated', (e: MessageEvent) => {
      try { push(JSON.parse(e.data)); } catch { /* ignore malformed */ }
    });
    return () => {
      es.close();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [studioId, enabled, arm]);

  if (!toast || !studioId || !enabled) return null;
  const many = toast.count > 1;

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => timer.current && clearTimeout(timer.current)}
      onMouseLeave={() => arm(AFTER_HOVER_MS)}
      className="animate-in slide-in-from-top-2 fade-in fixed inset-x-4 top-[84px] z-[9999] flex items-start gap-3 rounded-[16px] border border-[var(--border-default)] bg-white p-4 shadow-card duration-200 sm:inset-x-auto sm:right-6 sm:w-[360px] dark:bg-zinc-900"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      <button
        type="button"
        onClick={() => {
          setToast(null);
          // One escalation opens its conversation; several open the Escalated view.
          router.push(`/admin/studios/${studioId}/inbox?view=escalated${many ? '' : `&conversationId=${encodeURIComponent(toast.last.conversationId)}`}`);
        }}
        className="min-w-0 flex-1 text-left"
      >
        <p className="text-[14px] font-medium text-site-ink2 dark:text-zinc-100">{many ? `${toast.count} conversations escalated` : 'Conversation escalated'}</p>
        <p className="mt-0.5 text-[12px] leading-4 text-zinc-500 dark:text-zinc-400">{many ? 'Open Escalated chats' : toast.last.reason || 'Needs a person'}</p>
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setToast(null)}
        className="-m-1 rounded-lg p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
