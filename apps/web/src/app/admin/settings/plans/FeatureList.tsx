'use client';

import { useRef, useState } from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent, type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { GripVertical, Trash2 } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { cn } from '@/lib/cn';
import { moveItem, type Feature } from './logic';

// @dnd-kit/core is what the project has (not @dnd-kit/sortable): each row is both draggable and a drop target, a line
// shows where it will land, and the arrow keys move a picked-up row one row at a time.
const ROW_STEP = 37; // 36px row + 1px divider
const rowStep: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
  const dy = event.code === 'ArrowDown' ? ROW_STEP : event.code === 'ArrowUp' ? -ROW_STEP : 0;
  if (!dy) return undefined;
  event.preventDefault();
  return { x: currentCoordinates.x, y: currentCoordinates.y + dy };
};

function Row({ feature, mark, editing, onEdit, onDone, onRemove, textRef }: {
  feature: Feature;
  /** Where the dragged row will land, relative to this one. */
  mark: 'above' | 'below' | null;
  editing: boolean;
  onEdit: () => void;
  /** `null`: leave the text as it was. */
  onDone: (text: string | null, refocus: boolean) => void;
  onRemove: () => void;
  textRef: (el: HTMLButtonElement | null) => void;
}) {
  const drag = useDraggable({ id: feature.id });
  const drop = useDroppable({ id: feature.id });
  const finished = useRef(false); // Enter and Escape finish the edit; the blur that follows must not finish it again
  const finish = (text: string | null, refocus: boolean) => { if (!finished.current) { finished.current = true; onDone(text, refocus); } };

  return (
    <li
      ref={(el) => { drag.setNodeRef(el); drop.setNodeRef(el); }}
      style={drag.transform ? { transform: `translate3d(0, ${drag.transform.y}px, 0)` } : undefined}
      className={cn('relative flex h-9 items-center gap-1 bg-white pl-1 pr-0.5 dark:bg-zinc-900', drag.isDragging && 'z-10 rounded-[10px] shadow-card-hover ring-1 ring-[var(--border-default)]')}
    >
      {mark && <span aria-hidden="true" className={cn('absolute inset-x-1 h-0.5 rounded-full bg-site-ink2 dark:bg-white', mark === 'above' ? '-top-px' : '-bottom-px')} />}
      <IconButton ref={drag.setActivatorNodeRef} {...drag.attributes} {...drag.listeners} label={`Reorder ${feature.text}`} className="w-7 cursor-grab touch-none !rounded-md active:cursor-grabbing">
        <GripVertical aria-hidden="true" />
      </IconButton>
      {editing ? (
        <Input
          fieldSize="sm"
          autoFocus
          aria-label="Feature text"
          defaultValue={feature.text}
          onFocus={(e) => { finished.current = false; e.currentTarget.select(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); finish(e.currentTarget.value, true); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null, true); }
          }}
          onBlur={(e) => finish(e.currentTarget.value, false)}
          className="!h-7 min-w-0 flex-1 !rounded-md !border-site-ink2 !px-[7px]"
        />
      ) : (
        <button
          type="button"
          ref={textRef}
          onClick={onEdit}
          title="Click to edit"
          className="h-7 min-w-0 flex-1 cursor-text truncate rounded-md px-2 text-left text-[14px] text-[var(--text-primary)] outline-none hover:bg-site-ink2/[.04] focus-visible:ring-2 focus-visible:ring-site-ink2/30"
        >
          {feature.text}
        </button>
      )}
      <IconButton label="Remove feature" tone="danger" onClick={onRemove}><Trash2 /></IconButton>
    </li>
  );
}

/** A plan's features: drag (or pick up with Space and move with the arrows), click the text to edit, remove, add with Enter. */
export function FeatureList({ features, onChange, labelledBy }: { features: Feature[]; onChange: (next: Feature[]) => void; labelledBy: string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const [drag, setDrag] = useState<{ from: string; over: string | null } | null>(null);
  const texts = useRef(new Map<string, HTMLButtonElement>());
  const seq = useRef(0);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: rowStep }));

  const at = (id: string | null | undefined) => features.findIndex((f) => f.id === id);
  const named = (id: unknown) => features[at(String(id))]?.text ?? 'feature';
  const place = (id: unknown) => `position ${at(String(id)) + 1} of ${features.length}`;

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDrag(null);
    if (over) onChange(moveItem(features, at(String(active.id)), at(String(over.id))));
  };

  const add = () => {
    const text = adding.trim();
    if (!text) return;
    onChange([...features, { id: `added-${++seq.current}-${Math.random().toString(36).slice(2, 7)}`, text }]);
    setAdding('');
  };

  return (
    <>
      {features.length > 0 && (
        // A fixed id keeps dnd-kit's generated ids the same on the server and in the browser.
        <DndContext
          id="plan-features"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={({ active }) => setDrag({ from: String(active.id), over: null })}
          onDragOver={({ over }) => setDrag((d) => d && { ...d, over: over ? String(over.id) : null })}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDrag(null)}
          accessibility={{
            screenReaderInstructions: { draggable: 'Press Space to pick up this feature, use the up and down arrows to move it, press Space to drop it, or Escape to cancel.' },
            announcements: {
              onDragStart: ({ active }) => `Picked up ${named(active.id)}, ${place(active.id)}.`,
              onDragOver: ({ active, over }) => (over ? `${named(active.id)} is over ${place(over.id)}.` : undefined),
              onDragEnd: ({ active, over }) => (over ? `${named(active.id)} dropped at ${place(over.id)}.` : `${named(active.id)} dropped.`),
              onDragCancel: ({ active }) => `Moving ${named(active.id)} cancelled.`,
            },
          }}
        >
          <ul aria-labelledby={labelledBy} className="divide-y divide-[var(--border-default)] overflow-visible rounded-[12px] border border-[var(--border-default)] [&>li:first-child]:rounded-t-[11px] [&>li:last-child]:rounded-b-[11px]">
            {features.map((f, i) => (
              <Row
                key={f.id}
                feature={f}
                mark={drag && drag.over === f.id && drag.from !== f.id ? (at(drag.from) > i ? 'above' : 'below') : null}
                editing={editing === f.id}
                onEdit={() => setEditing(f.id)}
                onDone={(text, refocus) => {
                  // An emptied row keeps its old text: removing is what the bin is for.
                  const next = text?.trim();
                  if (next && next !== f.text) onChange(features.map((x) => (x.id === f.id ? { ...x, text: next } : x)));
                  setEditing(null);
                  if (refocus) setTimeout(() => texts.current.get(f.id)?.focus());
                }}
                onRemove={() => onChange(features.filter((x) => x.id !== f.id))}
                textRef={(el) => { if (el) texts.current.set(f.id, el); else texts.current.delete(f.id); }}
              />
            ))}
          </ul>
        </DndContext>
      )}
      <Input
        fieldSize="dense"
        aria-label="Add a feature"
        placeholder="Add a feature and press Enter"
        className={features.length ? 'mt-2' : undefined}
        value={adding}
        onChange={(e) => setAdding(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }}
      />
    </>
  );
}
