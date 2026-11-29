'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { TrendChart } from './charts';

/** Draws the trend chart at the width it gets, instead of shrinking a 640px drawing, so its labels stay 12px. */
export function TrendChartFit(props: ComponentProps<typeof TrendChart>) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.round(e.contentRect.width)));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return <div ref={ref}><TrendChart {...props} width={width} /></div>;
}
