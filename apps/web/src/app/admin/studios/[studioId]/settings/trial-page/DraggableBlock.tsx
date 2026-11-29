'use client';

import { useRef, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { CreditCard, User, Mail, Users, Calendar, Image as ImageIcon, Video as VideoIcon, Play, GripHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';
import type {
  PageBlock, TextBlockContent, ImageBlockContent, VideoBlockContent, FieldBlockContent,
  AmountBlockContent, PayButtonBlockContent,
} from '@/lib/types';
import { readableOn } from '@/lib/brand';
import { payLabel, textFont } from '@/lib/trialPageDefaults';
import { BLOCK_LABEL, MIN_H, MIN_W, youtubeId } from './blocks';

const GREY = '#9ca3af';

/**
 * An image or video as the page shows it: the picture, a video that plays muted and looped, or, for a YouTube link, its poster
 * with a play icon. Empty or broken links show a quiet tile. Fills its parent.
 */
export function MediaView({ kind, url }: { kind: 'image' | 'video'; url: string }) {
  const [broken, setBroken] = useState('');
  const src = url.trim();
  const yt = kind === 'video' ? youtubeId(src) : null;
  if (!src || (broken === src && !yt)) {
    return (
      <div className="grid h-full w-full place-items-center bg-zinc-100 text-zinc-400">
        {kind === 'image' ? <ImageIcon className="h-6 w-6" /> : <VideoIcon className="h-6 w-6" />}
      </div>
    );
  }
  if (yt) {
    return (
      <div className="relative h-full w-full bg-zinc-900">
        {broken !== src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`https://i.ytimg.com/vi/${yt}/hqdefault.jpg`} alt="" draggable={false} className="h-full w-full object-cover" onError={() => setBroken(src)} />
        )}
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-black/60 text-white"><Play className="h-5 w-5 fill-current" aria-hidden="true" /></span>
        </span>
      </div>
    );
  }
  if (kind === 'image') {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" draggable={false} className="h-full w-full object-cover" onError={() => setBroken(src)} />;
  }
  return <video src={src} muted loop autoPlay playsInline preload="metadata" className="h-full w-full object-cover" onError={() => setBroken(src)} />;
}

/** What a block looks like on the canvas. Mirrors the public page (src/app/trial-details), so the canvas is what customers get. */
export function BlockPreview({ block, amountText }: { block: PageBlock; amountText?: string | null }) {
  switch (block.type) {
    case 'text': {
      const c = block.content as TextBlockContent;
      return (
        <div
          className="h-full w-full"
          style={{
            fontSize: c.fontSize,
            color: c.color,
            fontWeight: c.weight === 'bold' ? 700 : 400,
            fontStyle: c.italic ? 'italic' : 'normal',
            textDecoration: c.underline ? 'underline' : 'none',
            textAlign: c.align ?? 'left',
            fontFamily: textFont(block.id, c.fontFamily),
            lineHeight: 1.3,
          }}
        >
          {c.text || <span style={{ opacity: 0.5 }}>Text block</span>}
        </div>
      );
    }
    case 'image':
      return <div className="h-full w-full overflow-hidden rounded-lg"><MediaView kind="image" url={(block.content as ImageBlockContent).url} /></div>;
    case 'video':
      return <div className="h-full w-full overflow-hidden rounded-lg"><MediaView kind="video" url={(block.content as VideoBlockContent).url} /></div>;
    case 'name_field':
    case 'email_field':
    case 'gender_field':
    case 'dob_field': {
      const c = block.content as FieldBlockContent;
      const Icon = { name_field: User, email_field: Mail, gender_field: Users, dob_field: Calendar }[block.type];
      return (
        <div className="flex h-full w-full flex-col justify-center gap-1">
          <span className="truncate text-[12px] font-medium leading-4" style={{ color: c.labelColor ?? '#4a4742' }}>{c.label}</span>
          <div className="flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2" style={{ backgroundColor: c.backgroundColor ?? '#ffffff' }}>
            <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: c.textColor ?? '#1f2937', opacity: 0.5 }} />
            <span className="text-sm" style={{ color: c.textColor ?? '#1f2937', opacity: 0.5 }}>…</span>
          </div>
        </div>
      );
    }
    case 'amount_display': {
      const c = block.content as AmountBlockContent;
      return (
        <div className="flex h-full w-full items-center justify-between gap-3 rounded-lg border border-[#030302]/[.1] px-3" style={{ backgroundColor: c.backgroundColor ?? '#ffffff' }}>
          <span className="min-w-0 truncate text-[13px] font-medium" style={{ color: c.labelColor ?? '#6b6862' }}>{c.label}</span>
          {amountText ? (
            <span className="shrink-0 text-[15px] font-semibold tabular-nums" style={{ color: c.textColor ?? '#030302' }}>{amountText}</span>
          ) : (
            <span className="text-xs" style={{ color: GREY }}>Lowest plan price</span>
          )}
        </div>
      );
    }
    case 'pay_button': {
      const c = block.content as PayButtonBlockContent;
      return (
        <div className="flex h-full w-full items-center justify-center rounded-lg px-3 text-[15px] font-semibold" style={{ background: c.color, color: readableOn(c.color) }}>
          <span className="truncate">{payLabel(c.label, amountText)}</span>
        </div>
      );
    }
    case 'card_fields':
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-zinc-300 bg-zinc-50 text-zinc-500">
          <CreditCard className="h-5 w-5" />
          <span className="text-xs font-medium">Secure card fields</span>
        </div>
      );
    default:
      return null;
  }
}

const box = (b: PageBlock, z = b.zIndex): React.CSSProperties => ({ position: 'absolute', left: b.x, top: b.y, width: b.width, height: b.height, zIndex: z });

/** A block with no editing, for the read-only canvas. */
export function StaticBlock({ block, amountText }: { block: PageBlock; amountText?: string | null }) {
  return <div style={box(block)}><BlockPreview block={block} amountText={amountText} /></div>;
}

export function DraggableBlock({
  block,
  isSelected,
  onSelect,
  onResize,
  amountText,
}: {
  block: PageBlock;
  isSelected: boolean;
  onSelect: () => void;
  onResize: (width: number, height: number) => void;
  amountText?: string | null;
}) {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({ id: block.id });
  const resizing = useRef<{ startX: number; startY: number; startW: number; startH: number } | null>(null);

  const style: React.CSSProperties = {
    ...box(block, isSelected ? 1000 : block.zIndex), // the selected block (and its handle) sits above the rest
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
  };

  function onResizeStart(e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    resizing.current = { startX: e.clientX, startY: e.clientY, startW: block.width, startH: block.height };
    function onMove(ev: PointerEvent) {
      const r = resizing.current;
      if (!r) return;
      onResize(Math.max(MIN_W, r.startW + ev.clientX - r.startX), Math.max(MIN_H, r.startH + ev.clientY - r.startY));
    }
    function onUp() {
      resizing.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      aria-label={`${BLOCK_LABEL[block.type]} block`}
      onFocus={onSelect}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className={cn(
        'cursor-grab touch-none rounded-lg active:cursor-grabbing',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-site-ink2',
        isSelected ? 'outline outline-2 outline-offset-2 outline-site-ink2' : 'hover:outline hover:outline-1 hover:outline-offset-2 hover:outline-zinc-300',
      )}
    >
      <div className="pointer-events-none h-full w-full">
        <BlockPreview block={block} amountText={amountText} />
      </div>
      {isSelected && (
        <div
          onPointerDown={onResizeStart}
          title="Drag to resize"
          className="absolute -bottom-3 -right-3 z-10 grid h-6 w-6 cursor-se-resize place-items-center rounded-full border-2 border-white bg-site-ink2 text-white shadow-sm"
        >
          <GripHorizontal className="h-3 w-3 rotate-45" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
