'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';

const body = 'px-6 py-5 text-[15px] leading-relaxed text-[var(--text-secondary)]';
const footer = 'flex flex-wrap justify-end gap-2 border-t border-site-ink/[0.07] px-6 py-4 dark:border-zinc-800';

/** Preview shows the saved page, so with edits it asks first. Esc, the backdrop and the close button only close this dialog. */
export function SaveBeforePreviewDialog({ open, saving, onClose, onSave, onSkip }: {
  open: boolean; saving: boolean; onClose: () => void; onSave: () => void; onSkip: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} widthClassName="max-w-md">
      <DialogHeader title="Save before previewing?" onClose={onClose} />
      <p className={body}>You have changes that aren&apos;t saved yet. The preview shows the last saved version of your page.</p>
      <div className={footer}>
        <Button variant="secondary" disabled={saving} onClick={onSkip}>Preview saved version</Button>
        <Button loading={saving} onClick={onSave}>Save and preview</Button>
      </div>
    </Dialog>
  );
}

/** When the browser won't copy for us: the link, already selected. */
export function CopyLinkDialog({ url, onClose }: { url: string | null; onClose: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (url) ref.current?.select(); }, [url]);
  return (
    <Dialog open={!!url} onClose={onClose} widthClassName="max-w-md">
      <DialogHeader title="Copy link" onClose={onClose} />
      <div className={body}>
        <p>Your browser didn&apos;t allow copying. Select the link below and copy it.</p>
        <Input ref={ref} readOnly autoFocus fieldSize="dense" value={url ?? ''} onFocus={(e) => e.currentTarget.select()} aria-label="Public link" className="mt-3" />
      </div>
      <div className={footer}>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
