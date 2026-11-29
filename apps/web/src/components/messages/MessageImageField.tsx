'use client';

import { ImagePlus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';

const OK_TYPE = /^image\/(jpeg|png|webp|gif)$/;
const MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPE_ERROR = 'Only JPEG, PNG, WebP and GIF images are allowed';
export const IMAGE_SIZE_ERROR = 'File size must be less than 10 MB';
/** The message a file earns, or null when it may be uploaded. */
export const checkImage = (file: { type: string; size: number }): string | null => (!OK_TYPE.test(file.type) ? IMAGE_TYPE_ERROR : file.size > MAX_BYTES ? IMAGE_SIZE_ERROR : null);

/**
 * The optional image on an automatic message (birthday message, birthday edit sheet): a thumbnail with Change and Remove, or an
 * "Add an image" button. It uploads through `api()` (so the CSRF header goes along) to the business's image endpoint, which answers
 * `{ mediaUrl }`; errors show inline. The new URL is only handed to `onChange`: the caller keeps it in its draft and saves it with the rest.
 */
export function MessageImageField({ businessId, url, onChange, onBusy, label = 'Image' }: {
  businessId: string; url: string; onChange: (url: string) => void; onBusy?: (busy: boolean) => void; label?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => onBusy?.(busy), [busy, onBusy]);
  useEffect(() => setBroken(false), [url]);

  async function upload(file: File) {
    setError(null);
    const bad = checkImage(file);
    if (bad) return setError(bad);
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await api<{ mediaUrl?: string }>(`/api/v1/studios/${businessId}/social-posts/upload-image`, { method: 'POST', body });
      if (!res?.mediaUrl) throw new Error('No image link came back.');
      onChange(res.mediaUrl);
    } catch (e) {
      setError(`Couldn’t upload ${file.name}. ${e instanceof Error && e.message ? e.message : 'Try again.'}`);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div>
      <p id={`${id}-label`} className="text-[14px] font-medium text-site-ink2">{label} <span className="font-normal text-site-ink/60">Optional</span></p>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" aria-labelledby={`${id}-label`} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {url && !broken && (
          // eslint-disable-next-line @next/next/no-img-element -- a user-supplied URL; plain <img>
          <img src={url} alt="" onError={() => setBroken(true)} className="h-14 w-14 rounded-[10px] border border-[var(--border-default)] object-cover" />
        )}
        {url && broken && <span className="text-[14px] text-site-ink/60">The image can’t be shown.</span>}
        <Button type="button" variant="secondary" size="sm" loading={busy} leftIcon={<ImagePlus className="h-4 w-4" aria-hidden="true" />} onClick={() => input.current?.click()}>
          {busy ? 'Uploading…' : url ? 'Change' : 'Add an image'}
        </Button>
        {url && !busy && <Button type="button" variant="ghost" size="sm" onClick={() => { setError(null); onChange(''); }}>Remove</Button>}
      </div>
      {error && <p role="alert" className="mt-1.5 text-[14px] text-red-600">{error}</p>}
    </div>
  );
}
