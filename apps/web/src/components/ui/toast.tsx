'use client';

import { createRoot } from 'react-dom/client';
import { Check, X } from 'lucide-react';

export interface ToastHandle { update: (message: string) => void; dismiss: () => void }

/**
 * Tiny imperative toast: a glass pill at the bottom centre that fades after 3.5s. No provider needed.
 *   toast('Platform gateway saved')  /  toast('Couldn’t copy', 'error')   ('success' is the same look as the default 'ok')
 * A `sticky` toast stays until dismissed, and `update()` changes its text: use it for progress ("Exporting… 300 of 1,200").
 *   const t = toast('Exporting…', 'ok', true); t.update('Exporting… 300 of 1,200'); t.dismiss();
 */
export function toast(message: string, kind: 'ok' | 'success' | 'error' = 'ok', sticky = false): ToastHandle {
  if (typeof document === 'undefined') return { update: () => undefined, dismiss: () => undefined };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  let done = false;
  const draw = (text: string) => root.render(
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-[120] flex justify-center px-4">
      <div className="site-glass animate-in fade-in slide-in-from-bottom-2 inline-flex min-h-11 items-center gap-2.5 rounded-[22px] bg-white/80 px-4 py-2 text-[14px] font-medium text-site-ink2 duration-300">
        {kind !== 'error'
          ? <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-site-green text-white"><Check className="h-3 w-3" strokeWidth={3} /></span>
          : <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-site-pulse text-[14px] font-semibold leading-none text-white">!</span>}
        {text}
      </div>
    </div>,
  );
  const dismiss = () => { if (done) return; done = true; root.unmount(); host.remove(); };
  draw(message);
  if (!sticky) setTimeout(dismiss, 3500);
  return { update: (m) => { if (!done) draw(m); }, dismiss };
}

/**
 * A toast with one action ("Undo"), in the bottom right so it doesn't sit under a bottom-centre selection bar. It goes away after
 * `ms`, or as soon as the action is used. Use it for a change that can be put back.
 */
export function actionToast(message: string, actionLabel: string, onAction: () => void, ms = 6000): ToastHandle {
  if (typeof document === 'undefined') return { update: () => undefined, dismiss: () => undefined };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  let done = false;
  const dismiss = () => { if (done) return; done = true; root.unmount(); host.remove(); };
  const draw = (text: string) => root.render(
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-[120] flex justify-center px-4 sm:justify-end sm:px-6 max-lg:bottom-24">
      <div className="site-glass animate-in fade-in slide-in-from-bottom-2 pointer-events-auto inline-flex min-h-11 max-w-full items-center gap-2.5 rounded-full bg-white/90 py-1.5 pl-4 pr-2 text-[14px] font-medium text-site-ink2 duration-300">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-site-green text-white"><Check className="h-3 w-3" strokeWidth={3} /></span>
        <span className="min-w-0">{text}</span>
        <button type="button" onClick={() => { setTimeout(dismiss); onAction(); }} className="h-8 shrink-0 rounded-full px-3 font-semibold underline underline-offset-4 outline-none hover:bg-site-ink/[.05] focus-visible:ring-2 focus-visible:ring-site-ink/30">{actionLabel}</button>
      </div>
    </div>,
  );
  draw(message);
  setTimeout(dismiss, ms);
  return { update: (m) => { if (!done) draw(m); }, dismiss };
}

/**
 * For when copying to the clipboard fails: the message, then the address in a box with its text already selected, so it can be
 * copied by hand. It stays until closed; a second one replaces the first.
 */
let openLinkToast: (() => void) | null = null;
export function linkToast(message: string, url: string): void {
  if (typeof document === 'undefined') return;
  openLinkToast?.();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const dismiss = () => { openLinkToast = null; root.unmount(); host.remove(); };
  openLinkToast = dismiss;
  root.render(
    <div role="alert" className="pointer-events-none fixed inset-x-0 bottom-6 z-[120] flex justify-center px-4">
      <div className="site-glass animate-in fade-in slide-in-from-bottom-2 pointer-events-auto w-full max-w-[420px] rounded-[18px] bg-white/95 p-3 duration-300">
        <div className="flex items-center gap-2.5">
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-site-pulse text-[14px] font-semibold leading-none text-white">!</span>
          <p className="min-w-0 flex-1 text-[14px] font-medium text-site-ink2">{message}</p>
          <button type="button" aria-label="Close" onClick={() => setTimeout(dismiss)} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-site-ink/60 outline-none hover:bg-site-ink/[.05] focus-visible:ring-2 focus-visible:ring-site-ink/30"><X className="h-4 w-4" /></button>
        </div>
        <input readOnly value={url} aria-label="Link to copy" ref={(el) => { el?.focus(); el?.select(); }} onFocus={(e) => e.currentTarget.select()}
          className="mt-2 h-9 w-full rounded-[10px] border border-site-ink/[0.12] bg-white px-3 font-mono text-[12px] text-site-ink2 outline-none focus-visible:border-site-ink2" />
      </div>
    </div>,
  );
}
