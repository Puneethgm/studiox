'use client';

import type { ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';

/**
 * The plain alert dialog: title, one line, two buttons; no icon, no ✕; the focus starts on cancel and only Escape or cancel close it
 * without confirming. Use it directly when the answer is saved while the dialog stays open (`busy`, with `busyLabel` on the button and
 * nothing able to close it); for a plain yes or no, `confirmDialog({ plain: true })` shows this same dialog.
 * `destructive` makes the confirm button red, for deletes; by default it is the ink primary.
 */
export function PlainConfirm({ open, title, message, cancelLabel = 'Cancel', confirmLabel = 'Confirm', busy = false, busyLabel, destructive = false, onCancel, onConfirm }: {
  open: boolean; title: string; message?: ReactNode; cancelLabel?: string; confirmLabel?: string;
  busy?: boolean; busyLabel?: string; destructive?: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <Dialog alert open={open} onClose={() => { if (!busy) onCancel(); }} label={title} widthClassName="max-w-[480px] !rounded-[18px] !bg-white dark:!bg-zinc-950">
      <div className="px-6 pb-5 pt-6">
        <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.015em] text-site-ink2 dark:text-zinc-100">{title}</h2>
        {message && <div className="mt-2 text-[14px] leading-5 text-site-ink/60 dark:text-zinc-400">{message}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" autoFocus disabled={busy} onClick={onCancel}>{cancelLabel}</Button>
          <Button variant={destructive ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>{busy && busyLabel ? busyLabel : confirmLabel}</Button>
        </div>
      </div>
    </Dialog>
  );
}
