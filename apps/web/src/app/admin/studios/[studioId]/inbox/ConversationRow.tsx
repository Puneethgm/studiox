'use client';

import { Image as ImageIcon, Star } from 'lucide-react';
import { StatusPill } from '@/app/admin/leads/parts';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatChatListTimestamp } from '@/lib/datetime';
import { ChannelAvatar } from './ChannelAvatar';
import { contactName, isPhotoPreview, previewText } from './logic';
import type { InboxConversation } from './model';

export function ConversationRow({ c, owner, open, checked, selecting, onOpen, onCheck, onStar }: {
  c: InboxConversation; owner: string; open: boolean; checked: boolean; selecting: boolean;
  onOpen: () => void; onCheck: (on: boolean) => void; onStar: () => void;
}) {
  const name = contactName(c);
  const unread = c.unreadCount > 0;
  return (
    <li className={cn('group relative border-b border-[var(--border-default)]', open ? 'bg-[#F3F1EE]' : 'hover:bg-site-ink/[0.03]')}>
      {open && <span aria-hidden="true" className="absolute inset-y-0 left-0 z-10 w-0.5 bg-site-ink" />}
      {/* The whole row opens the chat; the checkbox and star sit above this button. */}
      <button type="button" onClick={onOpen} aria-current={open || undefined} aria-label={`Open chat with ${name}${unread ? `, ${c.unreadCount} unread` : ''}`}
        className="absolute inset-0 h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink2/30" />
      <div className="pointer-events-none relative flex min-h-[72px] items-start gap-3 py-[7px] px-3">
        <span className="group/avatar pointer-events-auto relative mt-0.5">
          <ChannelAvatar name={name} kind={c.channelKind} />
          <label className={cn('absolute left-0 top-0 grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-white ring-1 ring-black/10 transition-opacity',
            checked || selecting ? 'opacity-100' : 'opacity-0 focus-within:opacity-100 group-hover/avatar:opacity-100')}>
            <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${name}`} className="h-4 w-4 cursor-pointer accent-[#121318]" />
          </label>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-[14px] leading-[18px] text-site-ink2', unread ? 'font-semibold' : 'font-medium')}>{name}</span>
            <span className="shrink-0 text-[13px] leading-[18px] tabular-nums text-site-ink/60" suppressHydrationWarning>{formatChatListTimestamp(c.lastMessageAt)}</span>
          </div>
          <div className="flex items-center gap-2">
            <p className={cn('flex min-w-0 flex-1 items-center gap-1.5 text-[14px] leading-[18px]', unread ? 'text-site-ink2' : 'text-site-ink/60')}>
              {isPhotoPreview(c) && <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              <span className="truncate">{previewText(c) || ' '}</span>
            </p>
            {unread && <span aria-hidden="true" className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-site-ink px-1.5 text-[12px] font-medium leading-none text-white">{c.unreadCount > 99 ? '99+' : c.unreadCount}</span>}
          </div>
          <div className="mt-0.5 flex min-h-[22px] items-center gap-2">
            {c.escalatedAt ? (
              <Tooltip label={c.escalatedReason || 'Needs a person'}>
                <span onClick={onOpen} className="pointer-events-auto inline-flex h-[22px] min-w-0 max-w-full cursor-pointer items-center rounded-full bg-site-blush px-2.5 text-[13px] text-rose-900">
                  <span className="truncate"><span className="font-medium">Escalated</span>{c.escalatedReason ? ` · ${c.escalatedReason}` : ''}</span>
                </span>
              </Tooltip>
            ) : (
              <>
                {c.leadStatus && <StatusPill status={c.leadStatus} />}
                {owner && <span className="truncate text-[13px] text-site-ink/60">{c.leadStatus && <span aria-hidden="true">· </span>}{owner}</span>}
              </>
            )}
            <button type="button" onClick={onStar} aria-pressed={c.isStarred} aria-label={c.isStarred ? `Unstar ${name}` : `Star ${name}`} title={c.isStarred ? 'Unstar' : 'Star'}
              className={cn('pointer-events-auto ml-auto grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full transition-opacity hover:bg-site-ink/[0.06] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/30',
                c.isStarred ? 'text-amber-500' : 'text-site-ink/45 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100')}>
              <Star className={cn('h-4 w-4', c.isStarred && 'fill-current')} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}
