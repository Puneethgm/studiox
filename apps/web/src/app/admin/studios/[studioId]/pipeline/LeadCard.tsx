'use client';

// One lead on the board: sand initials, name, where it came from and how old it is, then only what's worth a glance (hot, needs
// a person, a due reminder, the plan, the owner, a note). The card opens the lead; its checkbox and ⋯ menu don't.
import { useDraggable } from '@dnd-kit/core';
import { Bell, ExternalLink, Flame, Hand, MoreHorizontal, MoveRight, Square, SquareCheck, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { fmtDate, humanizeSource } from '@/app/admin/leads/data';
import { SourceIcon } from '@/app/admin/leads/parts';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/datetime';
import { LEAD_STATUS_LABELS, type Lead, type LeadStatus } from '@/lib/types';
import { LeadRowCheckbox } from '../leads/LeadRowCheckbox';
import { STAGES, STAGE_DOT, cardFlags, cardName, firstNote, ownerInitials } from './logic';

const FLAG_ICON = { hot: Flame, person: Hand, reminder: Bell } as const;

/** The stages for a "Move to" list, each with its status dot; the current one can't be picked. */
export const stageItems = (onPick: (s: LeadStatus) => void, current?: LeadStatus): MenuItem[] =>
  STAGES.map((s) => ({ key: s, label: LEAD_STATUS_LABELS[s], icon: <span aria-hidden="true" className={cn('h-2.5 w-2.5 shrink-0 rounded-full', STAGE_DOT[s])} />, disabled: s === current, onSelect: () => onPick(s) }));

const initials = (l: Lead) => {
  const name = l.name?.trim() ?? '';
  if (!name || /^unknown\b/i.test(name)) return '?';
  return [...name].length ? name.split(/\s+/).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join('') : '?';
};

export const Avatar = ({ text }: { text: string }) => (
  <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-site-sand text-[12px] font-medium text-site-ink2">{text}</span>
);

/** What a card shows. `controls` (checkbox, menu) are left off the copy that follows the pointer while dragging. */
function CardBody({ lead, studioId, checkbox, menu }: { lead: Lead; studioId: string; checkbox?: React.ReactNode; menu?: React.ReactNode }) {
  const name = cardName(lead);
  const source = lead.source?.trim() ?? '';
  const from = lead.campaignName?.trim() || (source ? humanizeSource(source) : '');
  const age = relativeTime(lead.createdAt);
  const flags = cardFlags(lead, (iso) => fmtDate(iso));
  const plan = lead.fitnessPlan?.trim();
  const owner = lead.assignedTo?.trim();
  const note = firstNote(lead.notes);
  return (
    <>
      <div className="flex h-7 items-center">
        {checkbox}
        <Avatar text={initials(lead)} />
        <Tooltip label={name}>
          <Link
            href={`/admin/studios/${studioId}/leads/${lead.id}`} draggable={false} tabIndex={-1} onClick={(e) => e.stopPropagation()}
            className="ml-2.5 min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-site-ink2"
          >
            {name}
          </Link>
        </Tooltip>
        {menu}
      </div>
      <Tooltip label={[from, age].filter(Boolean).join(' · ')}>
        <p className="mt-2 flex h-4 items-center gap-1.5 text-[13px] leading-4 text-site-ink/70">
          {source && <SourceIcon raw={source} className="h-3.5 w-3.5" />}
          <span className="min-w-0 truncate" suppressHydrationWarning>{[from, age].filter(Boolean).join(' · ')}</span>
        </p>
      </Tooltip>
      {(flags.length > 0 || plan || owner) && (
        <div className="mt-2 flex min-h-6 items-center gap-2">
          {flags.map((f) => {
            const Icon = FLAG_ICON[f.key];
            return (
              <Tooltip key={f.key} label={f.tip}>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] text-site-ink2">
                  <Icon className="h-3.5 w-3.5 text-site-ink/70" strokeWidth={1.75} role="img" aria-label={f.tip} />
                  {flags.length === 1 && f.label}
                </span>
              </Tooltip>
            );
          })}
          {plan && (
            <Tooltip label={plan}><span className="inline-block h-[22px] min-w-0 truncate rounded-full bg-site-ink/[.06] px-2.5 text-[12px] leading-[22px] text-site-ink2">{plan}</span></Tooltip>
          )}
          {owner && (
            <Tooltip label={owner}>
              <span role="img" aria-label={`Owner: ${owner}`} className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-full bg-site-sand text-[12px] font-medium text-site-ink2">{ownerInitials(owner)}</span>
            </Tooltip>
          )}
        </div>
      )}
      {note && <p className="mt-2 truncate text-[13px] leading-4 text-site-ink/60">{note}</p>}
    </>
  );
}

const CARD = 'rounded-[12px] border border-[var(--border-default)] bg-white p-3 text-left';

/** Keeps a control's pointer, click and key events from reaching the card (which would open it or pick it up), menus included. */
function Keep({ children, className }: { children: React.ReactNode; className?: string }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return <div className={className} onClick={stop} onPointerDown={stop} onMouseDown={stop} onTouchStart={stop} onKeyDown={stop}>{children}</div>;
}

export function LeadCard({ lead, studioId, selected, saving, onOpen, onMove, onToggle, onDelete }: {
  lead: Lead; studioId: string; selected: boolean; saving: boolean;
  onOpen: () => void; onMove: (to: LeadStatus) => void; onToggle: () => void; onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: lead.id, data: { lead } });
  const name = cardName(lead);
  const items: MenuItem[] = [
    { key: 'open', label: 'Open lead', icon: <ExternalLink />, href: `/admin/studios/${studioId}/leads/${lead.id}` },
    { key: 'move', label: 'Move to', icon: <MoveRight className="h-4 w-4" />, sub: stageItems(onMove, lead.status) },
    { key: 'select', label: selected ? 'Deselect' : 'Select', icon: selected ? <SquareCheck /> : <Square />, onSelect: onToggle },
    { key: 'sep', separator: true },
    { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', onSelect: onDelete },
  ];
  return (
    <div
      ref={(el) => { setNodeRef(el); setActivatorNodeRef(el); }}
      {...attributes}
      {...listeners}
      role="group"
      data-lead={lead.id}
      aria-label={`${name}, ${LEAD_STATUS_LABELS[lead.status]}${selected ? ', selected' : ''}`}
      aria-busy={saving || undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        listeners?.onKeyDown?.(e);
        if (e.key === 'Enter' && e.target === e.currentTarget && !isDragging) onOpen();
      }}
      className={cn(
        CARD, 'group relative cursor-pointer select-none outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-site-ink/60 focus-visible:ring-offset-1',
        selected && 'border-site-ink2 shadow-[0_0_0_1px_#121318]', saving && 'opacity-60', isDragging && 'opacity-40',
      )}
    >
      <CardBody
        lead={lead} studioId={studioId}
        checkbox={(
          // The box takes no room until the card is hovered or focused, it is ticked, or the screen is touch-only.
          <Keep className={cn(
            'shrink-0 overflow-hidden transition-[width,opacity] duration-150',
            selected ? 'w-6 opacity-100' : 'w-0 opacity-0 group-focus-within:w-6 group-focus-within:opacity-100 group-hover:w-6 group-hover:opacity-100 [@media(hover:none)]:w-6 [@media(hover:none)]:opacity-100',
          )}>
            <span className="flex w-6 items-center pl-px"><LeadRowCheckbox leadId={lead.id} label={`Select ${name}`} meta={{ name, dnd: !!lead.dndEnabled }} alwaysVisible /></span>
          </Keep>
        )}
        menu={(
          <Keep className="-mr-1 ml-1 shrink-0">
            <Menu label={`Actions for ${name}`} items={items} trigger={<IconButton size="sm" label={`Actions for ${name}`}><MoreHorizontal /></IconButton>} />
          </Keep>
        )}
      />
    </div>
  );
}

/** The copy that follows the pointer (or the arrow keys) during a drag. */
export function DragCard({ lead, studioId }: { lead: Lead; studioId: string }) {
  return <div className={cn(CARD, 'cursor-grabbing shadow-card-hover')}><CardBody lead={lead} studioId={studioId} /></div>;
}
