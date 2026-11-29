'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

// A YouTube page link can't play in a <video>, so it shows no hero (nothing is loaded from YouTube).
const YOUTUBE = /^https?:\/\/(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\//i;

/**
 * The hero: the business's image; with none, its video (muted, looping, no controls; nothing at all with reduced
 * motion). The API has no poster image. If it fails to load it disappears and the page uses the no-hero layout.
 */
export function HeroMedia({ image, video, alt, preview = false }: { image?: string; video?: string; alt: string; preview?: boolean }) {
  const still = (image ?? '').trim();
  const moving = (video ?? '').trim();
  const src = still || (YOUTUBE.test(moving) ? '' : moving);
  const [failed, setFailed] = useState('');
  const img = useRef<HTMLImageElement>(null);
  const vid = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    // An error that happened before React attached its handler.
    if (img.current && img.current.complete && img.current.naturalWidth === 0) setFailed(src);
    const v = vid.current;
    if (!v) return;
    if (v.error) return setFailed(src);
    // React doesn't write `muted` into the server HTML, and browsers only autoplay muted video.
    v.muted = true;
    v.play().catch(() => undefined);
  }, [src]);

  if (!src || failed === src) return null;
  const box = cn('block h-[180px] w-full rounded-[16px] object-cover', !preview && 'lg:h-[300px] lg:rounded-[20px]');
  return (
    <div className={cn('mb-5', !still && 'motion-reduce:hidden', !preview && 'lg:mb-6')}>
      {still
        // eslint-disable-next-line @next/next/no-img-element
        ? <img ref={img} src={src} alt={alt} className={box} onError={() => setFailed(src)} />
        : <video ref={vid} src={src} className={box} autoPlay muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1} onError={() => setFailed(src)} />}
    </div>
  );
}

/** The campaign description: line breaks kept, clamped to 4 lines (6 from 1024px) with "Read more" when it doesn't fit. */
export function Description({ text, preview = false }: { text: string; preview?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  const id = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setClipped(el.scrollHeight - el.clientHeight > 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text, open]);

  return (
    <div className={cn('mt-3', !preview && 'lg:max-w-[440px]')}>
      <p ref={ref} id={id} className={cn('whitespace-pre-line text-[15px] leading-relaxed text-[#6B6862] [overflow-wrap:anywhere]', !preview && 'lg:text-[17px]', !open && (preview ? 'line-clamp-4' : 'line-clamp-4 lg:line-clamp-6'))}>
        {text}
      </p>
      {(clipped || open) && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}
          className="mt-1 rounded-md text-[14px] font-medium text-site-ink2 underline decoration-site-ink2/30 underline-offset-4 hover:decoration-site-ink2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2">
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}
