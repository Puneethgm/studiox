'use client';

import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HelpCircle, Trash2, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { Button } from './Button';
import { PlainConfirm } from './PlainConfirm';
import { RoughFilter, SiteIcon } from '@/components/site/SiteIcon';
import { cn } from '@/lib/cn';

export type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 'danger' = trash icon by default, and Enter lands on Cancel. */
  tone?: 'default' | 'danger';
  /** lucide icon drawn as a bare SiteIcon (ink line, no tile). */
  icon?: React.ElementType;
  /** Optional icon inside the confirm button, e.g. <LogOut className="h-[18px] w-[18px]" />. */
  confirmIcon?: ReactNode;
  /** Red confirm button, for actions that can't be undone by pressing Enter (disconnects, deletes). Default: the ink primary. */
  destructive?: boolean;
  /** The plain alert-dialog look (screen 19c): title, one line, two buttons; no icon, no ✕, no hairline; only Escape or the cancel
   *  button close it without confirming, and the focus starts on cancel. */
  plain?: boolean;
};

/**
 * Drop-in, promise-based replacement for window.confirm(), styled to the platform.
 *   if (!(await confirmDialog({ title: 'Delete this offer?', tone: 'danger' }))) return;
 * Escape, backdrop click and Cancel resolve false. Needs no provider: each call mounts its own root.
 */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (ok: boolean) => {
      resolve(ok);
      // Unmount after the click finishes so focus can return to the opener first.
      setTimeout(() => { root.unmount(); host.remove(); });
    };
    root.render(<ConfirmDialog {...opts} onDone={done} />);
  });
}

// Site look: paper card, serif title, bare ink line icon (SiteIcon, no tile), glass pills.
// Cancel = the site's white glass CTA (.site-glass-btn); confirm = the platform's solid black primary Button.
const GLASS = 'shadow-[inset_0_1px_0_rgba(255,255,255,.45),0_12px_12px_2px_rgba(0,0,0,.08),0_2px_4px_-1px_rgba(0,0,0,.06)] ring-1 backdrop-blur-md transition-[transform,box-shadow] duration-300 hover:-translate-y-px hover:shadow-[inset_0_1px_0_rgba(255,255,255,.5),0_20px_25px_4px_rgba(0,0,0,.1),0_10px_10px_-5px_rgba(0,0,0,.04)] active:translate-y-0 focus-visible:outline-none';

function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'default', icon, confirmIcon, destructive, plain, onDone }: ConfirmOptions & { onDone: (ok: boolean) => void }) {
  const [open, setOpen] = useState(true);
  const close = (ok: boolean) => { setOpen(false); onDone(ok); };
  if (plain) {
    return <PlainConfirm open={open} title={title} message={message} cancelLabel={cancelLabel} confirmLabel={confirmLabel} onCancel={() => close(false)} onConfirm={() => close(true)} />;
  }
  const danger = tone === 'danger';
  const Icon = icon ?? (danger ? Trash2 : HelpCircle);

  return (
    <Dialog open={open} onClose={() => close(false)} label={title} widthClassName="relative max-w-[600px]">
      <RoughFilter />
      <button type="button" aria-label="Close" onClick={() => close(false)} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-site-ink/70 transition-colors hover:bg-site-ink/[0.05] hover:text-site-ink dark:text-zinc-400 dark:hover:bg-white/5">
        <X className="h-[18px] w-[18px]" strokeWidth={1.6} />
      </button>
      <div className="flex gap-5 px-6 pb-6 pt-7 pr-14 sm:px-8 sm:pr-16">
        <SiteIcon icon={Icon} className="mt-1 h-9 w-9 dark:text-zinc-100" />
        <div className="min-w-0 pt-1">
          <h2 className="font-display text-[24px] leading-[1.15] tracking-[-0.015em] text-site-ink2 dark:text-zinc-100 sm:text-[26px]">{title}</h2>
          {message && <div className="mt-2 text-[15px] leading-relaxed text-site-ink/60 dark:text-zinc-400">{message}</div>}
        </div>
      </div>
      <div className="flex justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4 dark:border-zinc-800 sm:px-8">
        <button type="button" onClick={() => close(false)} className={cn(GLASS, 'site-glass-btn relative h-11 rounded-full bg-white/30 px-6 text-[15px] font-medium text-site-ink2 ring-site-ink/10 focus-visible:ring-site-ink/35 dark:bg-white/5 dark:text-zinc-100 dark:ring-white/10')}>
          {cancelLabel}
        </button>
        <Button size="lg" variant={destructive ? 'danger' : 'primary'} autoFocus={!danger} onClick={() => close(true)} leftIcon={confirmIcon}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
