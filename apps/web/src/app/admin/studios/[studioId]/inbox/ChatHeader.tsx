'use client';

import { ChevronDown, ChevronLeft, ExternalLink, MoreHorizontal, PanelRight, Star, Trash2, UserRound } from 'lucide-react';
import { Combobox } from '@/components/ui/Combobox';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { cn } from '@/lib/cn';
import { ChannelAvatar } from './ChannelAvatar';
import { channelLabel, contactName, displayContact, findTeammate, ownerFirstName, teammateName } from './logic';
import type { InboxConversation, Teammate } from './model';

const SQUARE = 'rounded-[10px] border border-[var(--border-default)] bg-white';

export function ChatHeader({ studioId, conv, users, onBack, onOwner, onStar, onDelete, detailsOpen, onDetails }: {
  studioId: string; conv: InboxConversation; users: Teammate[]; onBack: () => void; onOwner: (owner: string) => void;
  onStar: () => void; onDelete: () => void; detailsOpen: boolean; onDetails: () => void;
}) {
  const name = contactName(conv);
  const value = displayContact(conv.contactValue);
  const owner = findTeammate(conv.assignedTo, users);
  const ownerId = owner?.email ?? conv.assignedTo ?? '';
  const first = ownerFirstName(conv.assignedTo, users);
  const people = users.filter((u) => u.active !== false || u.email === ownerId).map((u) => ({ id: u.email, label: teammateName(u) }));
  const items = [{ id: '', label: 'Unassigned', tile: false }, ...people, ...(ownerId && !people.some((p) => p.id === ownerId) ? [{ id: ownerId, label: first }] : [])];

  return (
    <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-[var(--border-default)] bg-white px-3 [container-type:inline-size] sm:gap-2.5 sm:px-4">
      <IconButton label="Back to conversations" onClick={onBack} className="-ml-1 sm:hidden"><ChevronLeft /></IconButton>
      <ChannelAvatar name={name} kind={conv.channelKind} />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[15px] font-medium leading-5 text-site-ink2">{name}</h2>
        <p className="truncate text-[13px] leading-4 text-site-ink/60">
          {/* In a very narrow column the number alone: the avatar's logo already says which channel. */}
          {value && value !== name ? <><span className="[@container(max-width:389px)]:hidden">{channelLabel(conv.channelKind)} · </span>{value}</> : channelLabel(conv.channelKind)}
        </p>
      </div>
      {/* The one place the owner is chosen. It belongs to the lead, so a chat with no lead has none. */}
      {conv.leadId && (
        <Combobox label="Owner" items={items} value={ownerId} onChange={onOwner} searchPlaceholder="Search teammates" width={240}
          trigger={<button type="button" role="combobox" aria-label={`Owner: ${first || 'Unassigned'}`} title={`Owner: ${first || 'Unassigned'}`}
            className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-[14px] font-medium text-site-ink2 hover:border-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25', SQUARE)}>
            <UserRound className="h-4 w-4 shrink-0 text-site-ink/60" aria-hidden="true" />
            {/* As the chat column narrows, drop the word "Owner", then the name, so the customer's number still fits. */}
            <span className="max-w-[140px] truncate [@container(max-width:459px)]:hidden">{first ? <><span className="[@container(max-width:539px)]:hidden">Owner: </span>{first}</> : 'Unassigned'}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-site-ink/50 [@container(max-width:459px)]:hidden" aria-hidden="true" />
          </button>} />
      )}
      <IconButton label={conv.isStarred ? 'Unstar conversation' : 'Star conversation'} aria-pressed={conv.isStarred} onClick={onStar} className={cn(SQUARE, conv.isStarred && 'text-amber-500 hover:text-amber-600')}>
        <Star className={conv.isStarred ? 'fill-current' : undefined} />
      </IconButton>
      <Menu label="More actions"
        trigger={<IconButton label="More actions" className={SQUARE}><MoreHorizontal /></IconButton>}
        items={[
          ...(conv.leadId ? [{ key: 'lead', label: 'Open lead page', icon: <ExternalLink />, href: `/admin/studios/${studioId}/leads/${conv.leadId}` }] : []),
          { key: 'delete', label: 'Delete conversation', icon: <Trash2 />, tone: 'danger' as const, onSelect: onDelete },
        ]} />
      <IconButton label={detailsOpen ? 'Hide details' : 'Show details'} aria-pressed={detailsOpen} onClick={onDetails} className={cn(SQUARE, detailsOpen && 'bg-[#EFEDEA]')}><PanelRight /></IconButton>
    </header>
  );
}
