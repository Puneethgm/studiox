import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';

// One seamless 240px tile of an irregular torn edge (starts and ends at the same height so it repeats cleanly).
const TORN = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 10' preserveAspectRatio='none'%3E%3Cpath d='M0 10V5L9 3L15 6L24 2L31 5L40 4L47 7L58 3L66 6L75 2L83 5L92 3L101 6L110 2L118 5L127 4L135 7L146 3L154 6L163 2L172 5L181 3L190 6L199 2L207 5L216 4L224 7L232 3L240 5V10Z'/%3E%3C/svg%3E\")";

const GRID = 'rgba(3,3,2,.1)';
const STYLE: CSSProperties = {
  backgroundColor: 'rgba(3,3,2,.045)',
  backgroundImage: `linear-gradient(to right, ${GRID} 1px, transparent 1px), linear-gradient(to bottom, ${GRID} 1px, transparent 1px)`,
  backgroundSize: '8px 8px',
  WebkitMaskImage: TORN,
  maskImage: TORN,
  WebkitMaskSize: '240px 100%',
  maskSize: '240px 100%',
  WebkitMaskRepeat: 'repeat-x',
  maskRepeat: 'repeat-x',
};

/**
 * A strip of torn grid paper that sits on the top edge of a card (place it inside a `relative` card). It peeks 10px
 * above the card and is inset 20px so it stays clear of the card's rounded corners.
 */
export function TornGridEdge({ className }: { className?: string }) {
  return <div aria-hidden="true" style={STYLE} className={cn('pointer-events-none absolute inset-x-5 -top-2.5 h-2.5', className)} />;
}
