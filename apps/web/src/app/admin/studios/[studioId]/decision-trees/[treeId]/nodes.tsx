'use client';

// What's drawn on the canvas: a step as a card that says when it fires and what it does, and the Start pill above the first steps.
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { ArrowLeft, ArrowRight, CornerDownRight, GitBranch, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode, type SyntheticEvent } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import type { NodeAction, TreeNode } from '@/lib/types';
import { ActionTile, blockItems } from './blocks';
import { START_WIDTH, actionLine, conditionLine } from './logic';
import { CAN_REORDER, CAN_REPARENT } from './treeCalls';

/** What a card or the Start pill can ask the editor to do. */
export interface CanvasActions {
  open: (id: string) => void;
  add: (parentId: string | null, action: NodeAction) => void;
  move: (id: string, dir: -1 | 1) => void;
  moveUnder: (id: string) => void;
  remove: (id: string) => void;
  editWho: () => void;
}

export type StepFlowNode = Node<{
  node: TreeNode; selected: boolean; /** On a test's matched path. */ lit: boolean; /** A test is showing and this isn't on its path. */ dim: boolean; matched: boolean;
  first: boolean; last: boolean; canMoveUnder: boolean; actions: CanvasActions;
}, 'step'>;
export type StartFlowNode = Node<{ who: string; lit: boolean; actions: CanvasActions }, 'start'>;

/** Keeps a control's clicks and keys to itself: its menu is drawn elsewhere, but its events still reach the card without this. */
function Keep({ children, className }: { children: ReactNode; className?: string }) {
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  return <div className={cn('nodrag nopan', className)} onClick={stop} onPointerDown={stop} onMouseDown={stop} onKeyDown={stop}>{children}</div>;
}

const HIDDEN = '!pointer-events-none !h-px !w-px !min-w-0 !border-0 !opacity-0';

// The tooltip goes round the button alone. Round the whole menu it would stay open while the menu has focus, and take the Escape
// meant for the menu.
const PlusButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function PlusButton(props, ref) {
  return (
    <Tooltip label="Add a step after this" side="bottom">
      <button
        {...props} ref={ref} type="button"
        className="grid h-6 w-6 place-items-center rounded-full border border-site-ink/20 bg-white text-site-ink2 shadow-sm outline-none hover:bg-site-sand focus-visible:ring-2 focus-visible:ring-site-ink/50"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </Tooltip>
  );
});

export function StepNode({ data }: NodeProps<StepFlowNode>) {
  const { node, selected, lit, dim, matched, first, last, canMoveUnder, actions } = data;
  const label = node.label || 'Untitled step';
  const items: MenuItem[] = [
    { key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => actions.open(node.id) },
    { key: 'add', label: 'Add a step after this', icon: <Plus className="h-4 w-4" />, sub: blockItems((a) => actions.add(node.id, a)) },
    ...(CAN_REORDER ? [
      { key: 'left', label: 'Move left', icon: <ArrowLeft />, disabled: first, onSelect: () => actions.move(node.id, -1) },
      { key: 'right', label: 'Move right', icon: <ArrowRight />, disabled: last, onSelect: () => actions.move(node.id, 1) },
    ] : []),
    ...(CAN_REPARENT ? [{ key: 'under', label: 'Move under…', icon: <CornerDownRight />, disabled: !canMoveUnder, onSelect: () => actions.moveUnder(node.id) }] : []),
    { key: 'sep', separator: true },
    { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', onSelect: () => actions.remove(node.id) },
  ];
  const when = conditionLine(node), does = actionLine(node);
  return (
    <div
      role="group" tabIndex={0} data-step={node.id} aria-label={`${label}. ${when}. ${does}${selected ? '. Open in the panel' : ''}`}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); actions.open(node.id); } }}
      className={cn(
        'relative w-[220px] cursor-pointer rounded-[10px] border bg-white p-2.5 text-left outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-site-ink/60 focus-visible:ring-offset-1',
        selected || lit ? 'border-site-ink2 shadow-[0_0_0_0.5px_theme(colors.site.ink2)]' : 'border-[var(--border-default)]',
        dim && 'opacity-40',
      )}
    >
      <Handle type="target" position={Position.Top} className={HIDDEN} />
      {matched && <span className="absolute -top-[19px] right-0 rounded-full bg-site-mint px-2 text-[12px] font-medium leading-[18px] text-site-ink2">Matched</span>}
      <div className="flex h-[22px] items-center gap-2">
        <ActionTile action={node.action} />
        <Tooltip label={label}><span className="min-w-0 flex-1 truncate text-[14px] font-medium text-site-ink2">{label}</span></Tooltip>
        <Keep className="-mr-1 shrink-0">
          <Menu label={`Actions for ${label}`} items={items} trigger={<IconButton size="sm" label={`Actions for ${label}`} title={undefined} className="!h-6 !w-6"><MoreHorizontal /></IconButton>} />
        </Keep>
      </div>
      <p className="mt-1.5 truncate text-[13px] leading-4 text-site-ink/60">{when}</p>
      <p className="mt-1 truncate text-[13px] leading-4 text-site-ink/80">{does}</p>
      <Keep className="absolute -bottom-3 left-1/2 -translate-x-1/2">
        <Menu label={`Add a step after ${label}`} heading="Add a step" align="start" items={blockItems((a) => actions.add(node.id, a))} trigger={<PlusButton aria-label={`Add a step after ${label}`} />} />
      </Keep>
      <Handle type="source" position={Position.Bottom} className={HIDDEN} />
    </div>
  );
}

export function StartPill({ who, lit, onClick }: { who: string; lit?: boolean; onClick: () => void }) {
  return (
    <Tooltip label="Choose who this tree responds to">
      <button
        type="button" onClick={onClick}
        className={cn(
          'nodrag nopan inline-flex h-9 max-w-full items-center gap-2 rounded-full border bg-white px-4 text-[14px] text-site-ink2 outline-none hover:bg-site-sand/50 focus-visible:ring-2 focus-visible:ring-site-ink/50',
          lit ? 'border-site-ink2 shadow-[0_0_0_0.5px_theme(colors.site.ink2)]' : 'border-dashed border-site-ink/40',
        )}
      >
        <GitBranch className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate"><span className="font-medium">Start</span> · {who}</span>
      </button>
    </Tooltip>
  );
}

export function StartNode({ data }: NodeProps<StartFlowNode>) {
  return (
    <div className="relative flex justify-center" style={{ width: START_WIDTH }}>
      <StartPill who={data.who} lit={data.lit} onClick={data.actions.editWho} />
      <Handle type="source" position={Position.Bottom} className={HIDDEN} />
    </div>
  );
}
