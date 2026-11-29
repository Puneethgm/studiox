'use client';

import { ImageUp, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { TextField } from './Field';
import { Button } from './Button';

export const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 5 * 1024 * 1024; // ponytail: client-side cap; the upload endpoint's own limit is unverified

/**
 * 120px square logo picker: drag and drop or click, square (cropped) preview, or "paste a URL" instead.
 * Keeps the File in memory; the caller uploads it once it has a business id.
 */
export function LogoDropzone({
  file,
  url,
  onFile,
  onUrl,
  error,
  onError,
  fallback,
}: {
  file: File | null;
  url: string;
  onFile: (f: File | null) => void;
  onUrl: (u: string) => void;
  error?: string;
  onError: (message: string | undefined) => void;
  /** Shown in the box when there's no logo (e.g. initials on the brand colour). */
  fallback: React.ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [urlMode, setUrlMode] = useState(!!url && !file);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  function take(f: File | undefined) {
    if (!f) return;
    if (!LOGO_TYPES.includes(f.type)) return onError('Use a JPG, PNG, WebP or GIF image.');
    if (f.size > MAX_BYTES) return onError('That image is over 5 MB. Try a smaller one.');
    onError(undefined);
    onUrl('');
    setUrlMode(false);
    onFile(f);
  }

  const shown = preview ?? (urlMode && /^https?:\/\//.test(url) ? url : null);

  return (
    <div className="flex flex-wrap items-start gap-5">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files[0]); }}
        aria-label={shown ? 'Replace logo' : 'Upload logo'}
        className={cn(
          'relative grid h-[120px] w-[120px] shrink-0 place-items-center overflow-hidden rounded-[16px] border-[1.5px] border-dashed bg-[var(--bg-page)] transition-colors',
          drag ? 'border-site-ink2 bg-site-sky/40' : error ? 'border-red-400' : 'border-zinc-300 hover:border-zinc-400 dark:border-zinc-600',
        )}
      >
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="" className="h-[104px] w-[104px] rounded-full object-cover" onError={() => urlMode && onError("That URL didn't load as an image.")} />
        ) : (
          fallback
        )}
      </button>
      <input ref={input} type="file" accept={LOGO_TYPES.join(',')} className="hidden" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />

      <div className="min-w-0 flex-1 pt-3">
        <p className="text-[14px] text-[var(--text-secondary)]">Square image, at least 256px. JPG, PNG, WebP or GIF.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="glass" onClick={() => input.current?.click()} leftIcon={<ImageUp className="h-4 w-4" />}>
            {shown ? 'Replace' : 'Upload'}
          </Button>
          {(file || url) && (
            <Button variant="ghost" size="sm" onClick={() => { onFile(null); onUrl(''); onError(undefined); }} leftIcon={<X className="h-3.5 w-3.5" />}>
              Remove
            </Button>
          )}
          {!urlMode && (
            <span className="text-[14px] text-[var(--text-secondary)]">
              or{' '}
              <button type="button" onClick={() => setUrlMode(true)} className="text-[var(--text-primary)] underline underline-offset-2">paste a URL</button>
            </span>
          )}
        </div>
        {urlMode && (
          <TextField
            className="text-[14px]"
            shellClassName="mt-3 h-10"
            type="url"
            inputMode="url"
            placeholder="https://…/logo.png"
            aria-label="Logo URL"
            value={url}
            invalid={!!error}
            onChange={(e) => { onFile(null); onError(undefined); onUrl(e.target.value.trim()); }}
          />
        )}
        {error && <p role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">{error}</p>}
      </div>
    </div>
  );
}
