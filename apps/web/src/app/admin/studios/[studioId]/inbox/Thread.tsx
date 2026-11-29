'use client';

// The message list. It follows new messages only while you're already at the bottom; otherwise it offers "New messages ↓".
// Older messages load as you near the top, without moving what you're reading.

import { ArrowDown } from 'lucide-react';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { formatDayDivider, dayKey } from '@/lib/datetime';
import { findTeammate, firstNameOf } from './logic';
import { MessageBubble } from './MessageBubble';
import type { InboxConversation, Teammate, ThreadMessage } from './model';
import type { Thread as ThreadState } from './useThread';

export function Thread({ conv, thread, users, me }: { conv: InboxConversation; thread: ThreadState; users: Teammate[]; me: { id: string; name: string } }) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const seen = useRef({ id: '', first: '', last: '', height: 0 });
  const [below, setBelow] = useState(false);
  const { messages } = thread;

  const toBottom = useCallback(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; atBottom.current = true; setBelow(false); }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const first = messages[0]?.id ?? '', last = messages[messages.length - 1]?.id ?? '';
    const was = seen.current;
    if (was.id !== conv.id || !was.last) {
      if (last) toBottom();
    } else if (last !== was.last) {
      // Something new at the end: follow it if you were there, or it's the message you're sending.
      if (atBottom.current || messages[messages.length - 1]?.local === 'sending') toBottom(); else setBelow(true);
    } else if (first !== was.first) {
      el.scrollTop += el.scrollHeight - was.height; // older messages went in above
    }
    seen.current = { id: conv.id, first, last, height: el.scrollHeight };
  }, [conv.id, messages, toBottom]);

  // Images and video change the height after they load: stay at the bottom if you were there.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const settle = () => { if (atBottom.current) el.scrollTop = el.scrollHeight; };
    el.addEventListener('load', settle, true);
    const resize = new ResizeObserver(settle);
    resize.observe(el);
    return () => { el.removeEventListener('load', settle, true); resize.disconnect(); };
  }, []);

  const teammate = (m: ThreadMessage) => {
    const u = users.find((x) => x.id === m.sourceUserId) ?? findTeammate(m.sourceUserId, users);
    if (u) return firstNameOf(u);
    return m.sourceUserId === me.id && me.name ? me.name : 'Team';
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={box} className="h-full overflow-y-auto thin-scrollbar px-4 py-4 sm:px-5"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (atBottom.current) setBelow(false);
          if (el.scrollTop < 200 && thread.hasMore) void thread.loadOlder();
        }}>
        {thread.load === 'loading' && messages.length === 0 ? (
          <div className="space-y-4" role="status" aria-label="Loading messages">
            {[['start', 'w-56'], ['end', 'w-72'], ['start', 'w-44'], ['end', 'w-60']].map(([side, w], i) => (
              <div key={i} className={side === 'end' ? 'flex justify-end' : 'flex'}><span className={`h-12 ${w} animate-pulse rounded-[14px] bg-site-ink/[0.06] motion-reduce:animate-none`} /></div>
            ))}
          </div>
        ) : thread.load === 'error' && messages.length === 0 ? (
          <div className="grid h-full place-items-center text-center">
            <div><p className="text-[14px] text-site-ink/70">Couldn’t load these messages.</p><Button variant="secondary" size="sm" className="mt-3" onClick={thread.reload}>Try again</Button></div>
          </div>
        ) : messages.length === 0 ? (
          <p className="grid h-full place-items-center text-[14px] text-site-ink/55">No messages yet. Say hello.</p>
        ) : (
          <ul className="space-y-3">
            {thread.loadingOlder && <li className="flex justify-center py-1" role="status" aria-label="Loading earlier messages"><span className="h-4 w-4 animate-spin rounded-full border-2 border-site-ink/15 border-t-site-ink motion-reduce:animate-none" /></li>}
            {messages.map((m, i) => {
              const newDay = i === 0 || dayKey(m.sentAt) !== dayKey(messages[i - 1]!.sentAt);
              return (
                <Fragment key={m.id}>
                  {newDay && <li className="flex justify-center py-1"><span className="rounded-full bg-[#EFEDEA] px-3 py-1 text-[13px] leading-4 text-site-ink/65" suppressHydrationWarning>{formatDayDivider(m.sentAt)}</span></li>}
                  <MessageBubble msg={m}
                    author={m.direction === 'outbound' ? (m.sourceKind === 'studio_user' ? teammate(m) : '') : m.senderName ?? ''}
                    canDelete={conv.channelKind === 'whatsapp_web' && m.direction === 'outbound' && !m.deletedAt && !m.local && m.status !== 'failed'}
                    onDelete={() => void thread.deleteForEveryone(m)} onRetry={() => thread.retry(m)} />
                </Fragment>
              );
            })}
          </ul>
        )}
      </div>
      {below && (
        <button type="button" onClick={toBottom} className="absolute bottom-3 left-1/2 inline-flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full bg-site-ink px-3.5 text-[13px] font-medium text-white shadow-card-hover">
          New messages <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
