'use client';

// The middle column: the open chat (header, escalation strip, thread, composer), or what to do when none is open.

import { ChevronLeft, MessagesSquare } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { agoWords } from '@/lib/datetime';
import type { Studio } from '@/lib/types';
import { ChatHeader } from './ChatHeader';
import { Composer, EMPTY_DRAFT, type Draft } from './Composer';
import { escalatedAgo } from './logic';
import type { Teammate } from './model';
import { Thread } from './Thread';
import type { Conversations } from './useConversations';
import type { Thread as ThreadState } from './useThread';
import type { ToolsState } from './useTools';

export function ChatPane({ studioId, openId, data, thread, users, me, tools, studio, drafts, onDraft, onClose, onDeleted, detailsOpen, onDetails, className }: {
  studioId: string; openId: string; data: Conversations; thread: ThreadState; users: Teammate[]; me: { id: string; name: string };
  tools: ToolsState; studio?: Studio; drafts: Record<string, Draft>; onDraft: (id: string, change: (d: Draft) => Draft) => void;
  onClose: () => void; onDeleted: () => void; detailsOpen: boolean; onDetails: () => void; className?: string;
}) {
  const conv = data.selected;
  const shell = cn('min-w-0 flex-1 flex-col bg-[#FAF8F5]', className);

  if (!openId) {
    return (
      <section aria-label="Chat" className={shell}>
        <div className="grid flex-1 place-items-center px-6 text-center">
          <div>
            <span aria-hidden="true" className="mx-auto grid h-10 w-10 place-items-center rounded-[10px] bg-site-sand text-site-ink2"><MessagesSquare className="h-5 w-5" strokeWidth={1.75} /></span>
            <h2 className="mt-3 text-[15px] font-medium text-site-ink2">Pick a conversation</h2>
            <p className="mt-1 text-[14px] leading-5 text-site-ink/60">Choose a chat on the left, or start a new one.</p>
          </div>
        </div>
      </section>
    );
  }
  if (!conv) {
    return (
      <section aria-label="Chat" className={shell}>
        <header className="flex h-14 shrink-0 items-center border-b border-[var(--border-default)] bg-white px-3"><IconButton label="Back to conversations" onClick={onClose} className="sm:hidden"><ChevronLeft /></IconButton></header>
        <div className="grid flex-1 place-items-center px-6 text-center" role="status">
          {data.missing
            ? <div><p className="text-[14px] text-site-ink/70">That conversation isn’t here any more.</p><Button variant="secondary" size="sm" className="mt-3" onClick={onClose}>Back to conversations</Button></div>
            : <span aria-label="Loading the conversation" className="h-5 w-5 animate-spin rounded-full border-2 border-site-ink/15 border-t-site-ink motion-reduce:animate-none" />}
        </div>
      </section>
    );
  }

  const reason = conv.escalatedReason || 'Needs a person';
  return (
    <section aria-label="Chat" className={shell}>
      <ChatHeader studioId={studioId} conv={conv} users={users} onBack={onClose}
        onOwner={(owner) => void data.setOwner(conv, owner)}
        onStar={() => void data.star([conv.id], !conv.isStarred, new Map([[conv.id, conv.isStarred]]))}
        onDelete={() => void data.remove([conv.id]).then((gone) => { if (gone.length) onDeleted(); })}
        detailsOpen={detailsOpen} onDetails={onDetails} />
      {conv.escalatedAt && (
        <div className="flex shrink-0 items-center gap-3 border-b border-rose-200 bg-[#FDF0F3] px-4 py-2">
          <Tooltip label={reason}>
            <p className="min-w-0 flex-1 truncate text-[14px] leading-5 text-rose-900" suppressHydrationWarning>{escalatedAgo(agoWords(conv.escalatedAt))} · {reason}</p>
          </Tooltip>
          <Button variant="outline" size="sm" className="h-7 shrink-0 border-emerald-300 bg-white text-emerald-800 hover:border-emerald-400 hover:bg-site-mint/50" onClick={() => void data.resolve(conv)}>Mark resolved</Button>
        </div>
      )}
      <Thread conv={conv} thread={thread} users={users} me={me} />
      <Composer studioId={studioId} conv={conv} draft={drafts[conv.id] ?? EMPTY_DRAFT} onDraft={onDraft}
        onSend={(id, body, attachments) => void thread.send(id, body, attachments)}
        templates={tools.templates} links={tools.triggerLinks} studio={studio} />
    </section>
  );
}
