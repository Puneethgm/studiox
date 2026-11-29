// Dragging on a board of columns (no sortable lists): where a drop lands, how the arrow keys move a picked-up card, and what a
// screen reader hears. @dnd-kit/sortable's `sortableKeyboardCoordinates` is for re-ordering lists and isn't installed; a
// column-to-column step is what this board needs.
import { pointerWithin, type Announcements, type CollisionDetection, type KeyboardCoordinateGetter } from '@dnd-kit/core';
import { LEAD_STATUS_LABELS, type Lead, type LeadStatus } from '@/lib/types';
import { cardName } from './logic';

/** Mouse and touch: the column under the pointer (precise enough for a 40px rail). Keyboard: the column the card's middle is over. */
export const boardCollision: CollisionDetection = (args) => {
  if (args.pointerCoordinates) return pointerWithin(args);
  const x = args.collisionRect.left + args.collisionRect.width / 2;
  return args.droppableContainers.filter((d) => { const r = args.droppableRects.get(d.id); return !!r && x >= r.left && x <= r.left + r.width; }).map((d) => ({ id: d.id }));
};

/** ← and → jump to the neighbouring column or rail; ↑ and ↓ do nothing (cards keep their newest-first order). */
export const columnKeys: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
  if (!event.code.startsWith('Arrow')) return undefined;
  event.preventDefault();
  const step = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
  const card = context.collisionRect;
  if (!step || !card) return currentCoordinates;
  const targets = [...context.droppableRects.entries()].sort((a, b) => a[1].left - b[1].left);
  const middle = card.left + card.width / 2;
  let at = targets.findIndex(([id]) => id === context.over?.id);
  if (at < 0) at = targets.reduce((best, [, r], i) => (Math.abs(r.left + r.width / 2 - middle) < Math.abs(targets[best]![1].left + targets[best]![1].width / 2 - middle) ? i : best), 0);
  const next = targets[Math.min(targets.length - 1, Math.max(0, at + step))];
  if (!next) return currentCoordinates;
  const rect = next[1];
  return { x: rect.left + rect.width / 2 - card.width / 2, y: rect.top + 52 };
};

export const screenReaderInstructions = {
  draggable: 'Press Enter to open the lead. To change its stage, press Space to pick it up, use the left and right arrow keys, then press Space to drop it, or Escape to cancel.',
};

const info = (active: { data: { current?: unknown } }) => (active.data.current as { lead?: Lead } | undefined)?.lead;
const stage = (id: unknown) => LEAD_STATUS_LABELS[id as LeadStatus] ?? '';

export const announcements: Announcements = {
  onDragStart: ({ active }) => { const l = info(active); return l ? `Picked up ${cardName(l)}. It is in ${stage(l.status)}.` : ''; },
  onDragOver: ({ active, over }) => { const l = info(active); return l ? (over ? `${cardName(l)} is over ${stage(over.id)}.` : `${cardName(l)} is not over a stage.`) : ''; },
  onDragEnd: ({ active, over }) => { const l = info(active); return l ? (over && over.id !== l.status ? `Dropped ${cardName(l)} in ${stage(over.id)}.` : `${cardName(l)} stays in ${stage(l.status)}.`) : ''; },
  onDragCancel: ({ active }) => { const l = info(active); return l ? `Cancelled. ${cardName(l)} stays in ${stage(l.status)}.` : ''; },
};
