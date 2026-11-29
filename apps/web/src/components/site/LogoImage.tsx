'use client';

import { useEffect, useRef, useState } from 'react';
import { PRODUCT, type Product } from '@/config/InfAIraSocial';

/**
 * The script wordmark loaded as an image file. If none of its files load, it shows the product name as text.
 * Size it with `className` (height); `textClassName` styles the fallback text. Pass `product` to force a
 * specific brand's wordmark independent of the global `InfAIraSocial` toggle (e.g. /login, /pricing, /about).
 */
export function LogoImage({ className = 'h-7 w-auto', textClassName = '', product = PRODUCT }: { className?: string; textClassName?: string; product?: Product }) {
  const [failed, setFailed] = useState(0); // how many of the files have failed so far
  const img = useRef<HTMLImageElement>(null);
  // The SVG first, then the same picture as WebP, then PNG: for a browser that can't draw one, or a file that won't load.
  const sources = ['svg', 'webp', 'png'].map((ext) => product.logoFile.replace(/svg$/, ext));

  // An error that fires before React hydrates never reaches onError, so check once after mount too.
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(1);
  }, []);

  const src = sources[failed];
  if (!src) return <span className={textClassName}>{product.name}</span>;
  return <img key={src} ref={img} src={src} alt={product.name} className={className} onError={() => setFailed(failed + 1)} />;
}
