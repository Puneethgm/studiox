// The five actions as the canvas, the block menu and the step form draw them: one neutral icon each, no colour coding.
import { ArrowRightLeft, Calendar, Headset, Link as LinkIcon, MessageSquare, type LucideIcon } from 'lucide-react';
import type { MenuItem } from '@/components/ui/Menu';
import { cn } from '@/lib/cn';
import type { NodeAction } from '@/lib/types';
import { ACTIONS, ACTION_HINTS, ACTION_LABELS } from './logic';

export const ACTION_ICONS: Record<NodeAction, LucideIcon> = {
  reply: MessageSquare, escalate_human: Headset, book_trial: Calendar, send_link: LinkIcon, change_status: ArrowRightLeft,
};

export function ActionTile({ action, className }: { action: NodeAction; className?: string }) {
  const Icon = ACTION_ICONS[action] ?? MessageSquare;
  return (
    <span aria-hidden="true" className={cn('grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[6px] bg-site-ink/[.06] text-site-ink/75', className)}>
      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
    </span>
  );
}

/** The "Add a step" menu's five choices. */
export const blockItems = (onPick: (action: NodeAction) => void): MenuItem[] =>
  ACTIONS.map((a) => ({ key: a, label: ACTION_LABELS[a], hint: ACTION_HINTS[a], icon: <ActionTile action={a} className="h-7 w-7 rounded-[8px]" />, onSelect: () => onPick(a) }));
