'use client';

// Small pieces the tool tabs and their sheets share: the initials circle, the "Discard?" question and the media box.

import { FileText, Loader2, Paperclip, X } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { api } from '@/lib/api';
import { brandInitials } from '@/lib/color';
import { cn } from '@/lib/cn';
import type { Attachment } from '@/lib/types';
import { attachmentKind, attachmentName, isUnknown } from './logic';
import { MEDIA_ACCEPT, errorText, linkedMedia, mediaTypeOfFile } from './toolLogic';

export const LABEL = 'mb-1.5 block text-[14px] font-medium text-site-ink2';
export const ERROR = 'mt-1.5 text-[14px] font-medium text-red-600';

export function Initials({ name, small }: { name: string; small?: boolean }) {
  return (
    <span aria-hidden="true" className={cn('grid shrink-0 place-items-center rounded-full bg-site-sand font-medium text-site-ink2', small ? 'h-5 w-5 text-[12px]' : 'h-7 w-7 text-[12px]')}>
      {isUnknown(name) ? '?' : brandInitials(name.replace(/^@/, ''))}
    </span>
  );
}

/**
 * A sheet's close: asks "Discard this …?" first when something was typed, and does nothing while saving. The returned
 * function never changes: the shared Dialog re-orders its Escape handling when `onClose` does.
 */
export function useDiscardGuard(what: string, dirty: boolean, busy: boolean, onClose: () => void) {
  const now = useRef({ what, dirty, busy, onClose, asking: false });
  Object.assign(now.current, { what, dirty, busy, onClose });
  return useCallback(async () => {
    const s = now.current;
    if (s.busy || s.asking) return;
    if (s.dirty) {
      s.asking = true;
      await new Promise((r) => setTimeout(r)); // opened now, the question would get the same Escape and close at once
      const ok = await confirmDialog({ title: `Discard this ${s.what}?`, message: 'What you’ve typed won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', plain: true, destructive: true });
      s.asking = false;
      if (!ok) return;
    }
    s.onClose();
  }, []);
}

/** One box for a message's file: upload one (or drop it here) or paste its link; then a preview with ✕. */
export function MediaBox({ studioId, value, onChange, onBusy }: { studioId: string; value: Attachment | null; onChange: (a: Attachment | null) => void; onBusy: (busy: boolean) => void }) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [link, setLink] = useState<string | null>(null); // null = the link field is closed
  const [error, setError] = useState('');

  async function upload(f: File) {
    setError('');
    const type = mediaTypeOfFile(f);
    if (!type) { setError('Use an image, a video, a PDF or a Word file.'); return; }
    setUploading(true); onBusy(true);
    try {
      const form = new FormData();
      form.append('file', f);
      const res = await api<{ url?: string; filename?: string }>(`/api/v1/studios/${studioId}/messaging/upload`, { method: 'POST', body: form });
      if (!res?.url) throw new Error('The upload didn’t return a file. Try again.');
      onChange({ type, url: res.url, name: res.filename || f.name });
    } catch (e) {
      setError(errorText(e, 'Upload failed. Try again.'));
    } finally {
      setUploading(false); onBusy(false);
    }
  }

  function addLink() {
    const media = linkedMedia(link ?? '');
    if (!media) { setError('Paste a full web address, starting with https://'); return; }
    setError(''); setLink(null); onChange(media);
  }

  const choice = 'rounded font-medium text-site-ink2 underline decoration-site-ink/30 underline-offset-2 outline-none hover:decoration-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30';
  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className={LABEL}>Media <span className="font-normal text-site-ink/55">(optional)</span></p>
      <input ref={file} type="file" accept={MEDIA_ACCEPT} className="hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
      {value ? (
        <div className="flex items-center gap-3 rounded-[12px] border border-[var(--border-default)] p-2">
          {attachmentKind(value) === 'image'
            // eslint-disable-next-line @next/next/no-img-element -- the attached file's own preview
            ? <img src={value.url} alt="" className="h-12 w-12 shrink-0 rounded-[8px] bg-site-ink/[.06] object-cover" />
            : attachmentKind(value) === 'video'
              ? <video src={value.url} muted playsInline preload="metadata" className="h-12 w-12 shrink-0 rounded-[8px] bg-site-ink/[.06] object-cover" />
              : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-site-ink/[.05]"><FileText className="h-5 w-5 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" /></span>}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium text-site-ink2">{attachmentName(value)}</span>
            <span className="block text-[13px] capitalize text-site-ink/55">{attachmentKind(value)}</span>
          </span>
          <IconButton label="Remove media" onClick={() => { onChange(null); setError(''); }}><X /></IconButton>
        </div>
      ) : link !== null ? (
        // Escape anywhere in this row closes the link field, not the sheet.
        <div className="flex items-center gap-2" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setLink(null); setError(''); } }}>
          <Input autoFocus type="url" aria-label="Media link" className="h-9 text-[14px]" placeholder="https://yourbusiness.com/menu.pdf" value={link} invalid={!!error}
            onChange={(e) => { setLink(e.target.value); setError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} />
          <Button size="md" variant="secondary" disabled={!link.trim()} onClick={addLink}>Add</Button>
          <IconButton label="Cancel the link" onClick={() => { setLink(null); setError(''); }}><X /></IconButton>
        </div>
      ) : (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f && !uploading) void upload(f); }}
          className="flex min-h-16 flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-[12px] border border-dashed border-site-ink/25 px-3 py-3 text-[14px] text-site-ink/65"
        >
          {uploading ? (
            <span role="status" className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Uploading…</span>
          ) : (
            <>
              <Paperclip className="mr-1 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <button type="button" className={choice} onClick={() => file.current?.click()}>Upload a file</button>
              <span>or</span>
              <button type="button" className={choice} onClick={() => { setLink(''); setError(''); }}>paste a link</button>
            </>
          )}
        </div>
      )}
      {error && <p role="alert" className={ERROR}>{error}</p>}
    </div>
  );
}
