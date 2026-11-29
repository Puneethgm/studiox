'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Counts a display value like "1,284", "38s", "312" or "$8.4k" up from zero the first time it scrolls
 * into view. Renders the final value on the server and for reduced-motion visitors.
 */
export function CountUp({ value, duration = 1100 }: { value: string; duration?: number }) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const m = value.match(/^(\D*)([\d.,]+)(.*)$/);
    const el = ref.current;
    if (!m || !el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const [, pre, num, suf] = m as unknown as [string, string, string, string];
    const target = parseFloat(num.replace(/,/g, ''));
    const dec = (num.split('.')[1] ?? '').length;
    const fmt = (n: number) =>
      pre + (num.includes(',') ? n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : n.toFixed(dec)) + suf;

    let raf = 0;
    setText(fmt(0));
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / duration);
        setText(fmt(target * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [value, duration]);

  return <span ref={ref} className="tabular-nums">{text}</span>;
}
