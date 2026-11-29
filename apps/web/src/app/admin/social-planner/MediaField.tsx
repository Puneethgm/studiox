'use client';

import { ImageOff, UploadCloud } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Tabs } from '@/components/ui/Tabs';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

const isVideo = (url: string) => /\.(mp4|mov)(\?|$)/i.test(url);
export const fileNameOf = (url: string) => {
  const last = url.split('?')[0]!.split('/').filter(Boolean).pop() ?? '';
  try { return decodeURIComponent(last); } catch { return last; }
};

// What a post may carry. The size and image types are the old image uploader's rules; MP4 and MOV are allowed because the
// planner shows video posts (whether the upload endpoint takes video is the backend's call: its answer is shown inline).
const OK_TYPE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|quicktime))$/;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime';
const MAX_BYTES = 10 * 1024 * 1024;
export const TYPE_ERROR = 'Only JPEG, PNG, WebP and GIF images, or MP4 and MOV videos, are allowed';
export const SIZE_ERROR = 'File size must be less than 10 MB';
/** The message a file earns, or null when it may be uploaded. */
export const checkFile = (file: { type: string; size: number }): string | null => (!OK_TYPE.test(file.type) ? TYPE_ERROR : file.size > MAX_BYTES ? SIZE_ERROR : null);

const isLink = (v: string) => { try { const u = new URL(v); return u.protocol === 'https:' && u.hostname.includes('.'); } catch { return false; } };

type Mode = 'upload' | 'url';

/**
 * Image or video for the post: upload a file (through `api()`, so the CSRF header goes along) or paste a link.
 * `live` (a business's planner): the link field stays a normal input, and the preview appears below it once the link is a valid
 * https address; without it the link is added with the "Add" button and then replaces the field.
 */
export function MediaField({ labelId, businessId, url, name, onChange, onBusy, live }: {
  labelId: string; businessId: string; url: string; name: string; onChange: (url: string, name: string) => void; onBusy: (busy: boolean) => void; live?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>('upload');
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [drag, setDrag] = useState(false);
  const fromLink = useRef(false); // the current media came from the typed link (live mode), so emptying the field clears it

  useEffect(() => onBusy(uploading !== null), [uploading, onBusy]);
  useEffect(() => setBroken(false), [url]);

  // Live mode: a valid link becomes the media shortly after the typing stops; a link that stops being valid takes it away again.
  useEffect(() => {
    if (!live || mode !== 'url') return;
    const v = link.trim();
    if (isLink(v)) {
      const t = setTimeout(() => { fromLink.current = true; onChange(v, fileNameOf(v) || 'Linked media'); }, 350);
      return () => clearTimeout(t);
    }
    if (fromLink.current) { fromLink.current = false; onChange('', ''); }
  }, [link, live, mode]); // eslint-disable-line react-hooks/exhaustive-deps -- onChange only sets state

  async function upload(file: File) {
    setError(null);
    const bad = checkFile(file);
    if (bad) { setError(bad); return; }
    setUploading(file.name);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await api<{ mediaUrl?: string }>(`/api/v1/studios/${businessId}/social-posts/upload-image`, { method: 'POST', body });
      if (!res?.mediaUrl) throw new Error('No media link came back.');
      fromLink.current = false;
      onChange(res.mediaUrl, file.name);
    } catch (e) {
      setError(`Couldn’t upload ${file.name}. ${e instanceof Error && e.message ? e.message : 'Try again.'}`);
    } finally {
      setUploading(null);
    }
  }

  function addLink() {
    const v = link.trim();
    if (!v) return;
    try {
      if (new URL(v).protocol !== 'https:') throw new Error('http');
    } catch { setLinkError('Use an https:// link.'); return; }
    setLinkError(null);
    onChange(v, fileNameOf(v) || 'Linked media');
    setLink('');
  }

  const remove = () => { fromLink.current = false; setLink(''); setLinkError(null); onChange('', ''); setError(null); };

  const preview = url ? (
    <div className={cn('flex items-center gap-3 rounded-[12px] border border-[var(--border-default)] p-2.5', live && mode === 'url' && 'mt-2.5')}>
      <div className="grid h-[120px] w-[120px] shrink-0 place-items-center overflow-hidden rounded-[10px] bg-site-ink/[.05]">
        {broken ? <ImageOff className="h-6 w-6 text-site-ink/40" aria-label="Preview unavailable" />
          : isVideo(url) ? <video src={url} muted playsInline preload="metadata" className="h-full w-full object-cover" onError={() => setBroken(true)} />
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={url} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />}
      </div>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-medium text-site-ink2">{name || fileNameOf(url) || 'Media'}</p>
        <button type="button" onClick={remove} className="mt-1 rounded text-[14px] text-site-ink2 underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">Remove</button>
      </div>
    </div>
  ) : null;

  const dropzone = (
    <>
      <input ref={input} id={`${id}-file`} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-labelledby={labelId}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
      <button
        type="button" disabled={!businessId || uploading !== null} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f && businessId && !uploading) void upload(f); }}
        className={cn(
          'flex w-full flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed px-4 py-6 text-center outline-none transition-colors',
          'focus-visible:ring-2 focus-visible:ring-site-ink/30 disabled:cursor-not-allowed disabled:opacity-60',
          drag ? 'border-site-ink2 bg-site-ink/[.05]' : 'border-site-ink/25 hover:border-site-ink/50 hover:bg-site-ink/[.02]',
        )}
      >
        <UploadCloud className="h-6 w-6 text-site-ink/55" aria-hidden="true" />
        <span className="text-[15px] font-medium text-site-ink2">{uploading ? `Uploading ${uploading}…` : 'Upload an image or video'}</span>
        <span className="text-[13px] text-site-ink/60">{businessId ? 'Click to choose, or drop a file here. Images, MP4 or MOV, up to 10 MB.' : 'Pick a business first.'}</span>
      </button>
    </>
  );

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <span id={labelId} className="text-[14px] font-medium text-slate-700">Media</span>
        <Tabs<Mode> size="sm" label="Media source" value={mode} onChange={(m) => { setMode(m); setError(null); setLinkError(null); }} items={[{ key: 'upload', label: 'Upload' }, { key: 'url', label: 'Image URL' }]} />
      </div>

      {live && mode === 'url' ? (
        <>
          <Input aria-labelledby={labelId} type="url" fieldSize="lg" className="text-[15px]" placeholder="https://example.com/image.jpg" value={link} invalid={!!linkError}
            onChange={(e) => { setLink(e.target.value); setLinkError(null); }}
            onBlur={() => { const v = link.trim(); if (v && !isLink(v)) setLinkError('Use an https:// link.'); }} />
          {preview}
        </>
      ) : url ? preview : mode === 'upload' ? dropzone : (
        <div className="flex gap-2">
          <Input aria-labelledby={labelId} type="url" fieldSize="lg" className="text-[15px]" placeholder="https://example.com/image.jpg" value={link} invalid={!!linkError}
            onChange={(e) => { setLink(e.target.value); setLinkError(null); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} />
          <Button size="lg" variant="secondary" onClick={addLink} disabled={!link.trim()}>Add</Button>
        </div>
      )}
      {mode === 'url' && (linkError ? <p role="alert" className="mt-1.5 text-[14px] text-red-600">{linkError}</p> : !url && <p className="mt-1.5 text-[13px] text-site-ink/60">A direct link to an image or MP4</p>)}
      {error && <p role="alert" className="mt-2 text-[14px] text-red-600">{error}</p>}
    </div>
  );
}
