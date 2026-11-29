'use client';

import { useRef, useState } from 'react';

/**
 * Instant hover/tap tooltips for the overview's charts. Any element inside with `data-tip="line 1\nline 2"`
 * (SVG marks included) shows its text in an ink bubble that follows the pointer. The first line is the heading.
 */
export function ChartTips({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ lines: string[]; x: number; y: number; flip: boolean } | null>(null);

  function track(e: React.PointerEvent) {
    const el = (e.target as Element).closest('[data-tip]');
    const box = ref.current?.getBoundingClientRect();
    if (!el || !box) return setTip(null);
    const x = e.clientX - box.left;
    setTip({ lines: el.getAttribute('data-tip')!.split('\n'), x, y: e.clientY - box.top, flip: e.clientX > window.innerWidth - 200 });
  }

  return (
    <div ref={ref} className={`relative ${className ?? ''}`} onPointerMove={track} onPointerDown={track} onPointerLeave={() => setTip(null)}>
      {children}
      {tip && (
        <div role="tooltip" style={{ left: tip.x, top: tip.y }}
          className={`pointer-events-none absolute z-50 !mt-0 -translate-y-[calc(100%+12px)] whitespace-nowrap rounded-[10px] bg-site-ink px-3 py-2 text-[12px] leading-[17px] text-white/75 shadow-card-hover ${tip.flip ? '-translate-x-[calc(100%-12px)]' : '-translate-x-3'}`}>
          <div className="font-medium text-white">{tip.lines[0]}</div>
          {tip.lines.slice(1).map((l) => <div key={l}>{l}</div>)}
        </div>
      )}
    </div>
  );
}
