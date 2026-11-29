'use client';

import { useEffect, useState } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';

/** One line of text. When it doesn't fit, resting on it shows all of it. */
export function OneLine({ text, className }: { text: string; className?: string }) {
  const [el, setEl] = useState<HTMLSpanElement | null>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    if (!el) return;
    const read = () => setCut(el.scrollWidth > el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, text]);
  return (
    <Tooltip label={text} side="right" delay={300} disabled={!cut}>
      <span ref={setEl} className={cn('block truncate', className)}>{text}</span>
    </Tooltip>
  );
}
