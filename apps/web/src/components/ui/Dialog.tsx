'use client';

import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { RoughFilter } from '@/components/site/SiteIcon';

// Elements Tab can land on. Visibility is checked at use time.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Lets DialogHeader name the dialog: Dialog owns the id, the header claims it.
const TitleContext = createContext<{ titleId: string; setHasTitle: (v: boolean) => void } | null>(null);

// Open dialogs, oldest first (see the Escape handler in Dialog).
const openDialogs: object[] = [];

// Generic modal shell — escape-to-close, backdrop-click-to-close, locks page
// scroll while open, rendered via a portal so it always sits above the rest
// of the app regardless of where it's mounted (e.g. from AppShell, so it can
// be opened from any page).
//
// Accessibility: announced as a modal dialog named by its DialogHeader; focus
// moves in on open (unless a child already took it via autoFocus), Tab/Shift+Tab
// stay inside, and focus returns to whatever opened it on close.
export function Dialog({
  open,
  onClose,
  children,
  widthClassName = 'max-w-lg',
  label,
  placement = 'center',
  alert = false,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  widthClassName?: string;
  /** Accessible name when the dialog has no DialogHeader. */
  label?: string;
  /** 'right' = a full-height sheet sliding in from the right edge. 'left' = a white full-height drawer from the left (the phone menu). */
  placement?: 'center' | 'right' | 'left';
  /** An alert dialog (a question that needs an answer): announced as one, and a backdrop click doesn't close it. Escape still does. */
  alert?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    // Only the topmost open dialog reacts to Escape, so closing a nested one leaves its parent open.
    const me = {};
    openDialogs.push(me);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && openDialogs[openDialogs.length - 1] === me) onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      openDialogs.splice(openDialogs.indexOf(me), 1);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  const titleId = useId();
  const [hasTitle, setHasTitle] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Focus in on open, back out on close. Keyed on `open` alone (not onClose,
  // which callers re-create every render) so focus is never re-grabbed mid-edit.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // A child using autoFocus has already taken focus — leave it there.
    if (panel && !panel.contains(document.activeElement)) {
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getClientRects().length > 0,
      );
      // First real control; the header's Close button only if nothing else exists,
      // so a stray Enter on open never dismisses the dialog.
      (items.find((el) => el.getAttribute('aria-label') !== 'Close') ?? items[0] ?? panel).focus();
    }
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  // Keep Tab inside the dialog. Focus that is outside the panel (e.g. inside a
  // portalled popover such as MultiSelect, whose events still bubble here
  // through React) is left alone.
  function onPanelKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return;
    const panel = panelRef.current;
    const active = document.activeElement;
    if (!panel || !active || !panel.contains(active)) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.getClientRects().length > 0,
    );
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      e.preventDefault();
      return;
    }
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  if (!open || typeof document === 'undefined') return null;

  return (
    <TitleContext.Provider value={{ titleId, setHasTitle }}>
      {createPortal(
        <div
          className={`fixed inset-0 z-[100] flex bg-black/50 backdrop-blur-sm ${placement === 'right' ? 'justify-end p-0' : placement === 'left' ? 'justify-start p-0' : 'items-center justify-center p-4'}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !alert) onClose();
          }}
        >
          <div
            ref={panelRef}
            role={alert ? 'alertdialog' : 'dialog'}
            aria-modal="true"
            aria-labelledby={hasTitle ? titleId : undefined}
            aria-label={hasTitle ? undefined : label}
            tabIndex={-1}
            onKeyDown={onPanelKeyDown}
            className={`flex w-full ${widthClassName} flex-col overflow-hidden outline-none dark:border-zinc-800 dark:bg-zinc-950 ${
              placement === 'left'
                ? 'h-full max-h-none bg-white animate-in slide-in-from-left duration-200 motion-reduce:animate-none'
                : `site-shadow-block border border-site-ink/[0.06] bg-site-paper ${placement === 'right' ? 'h-full max-h-none rounded-l-[28px] rounded-r-none animate-in slide-in-from-right duration-300' : 'max-h-[92vh] rounded-[28px]'}`
            }`}
          >
            {children}
          </div>
        </div>,
        document.body,
      )}
    </TitleContext.Provider>
  );
}

// Standard header row for Dialog content: icon + title on the left, close X
// on the right, with a bottom divider separating it from the body.
export function DialogHeader({
  icon,
  title,
  onClose,
}: {
  icon?: React.ReactNode;
  title: string;
  onClose: () => void;
}) {
  const ctx = useContext(TitleContext);
  const setHasTitle = ctx?.setHasTitle;
  // Tell the enclosing Dialog it has a title, so it can label itself with it.
  useEffect(() => {
    setHasTitle?.(true);
    return () => setHasTitle?.(false);
  }, [setHasTitle]);

  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-site-ink/[0.07] px-6 py-4 dark:border-zinc-800">
      <div className="flex min-w-0 items-center gap-2.5">
        {/* Bare SiteIcon style: 36px ink line icon, no tile. A state colour the caller set
            (red/rose, amber, emerald) is kept; any other tint becomes ink. */}
        {icon && (
          <span
            aria-hidden="true"
            className="flex shrink-0 text-site-ink2 dark:text-zinc-100 [&>svg.lucide]:h-9 [&>svg.lucide]:w-9 [&>svg.lucide]:[filter:url(#site-rough)] [&>svg.lucide:not([class*=red-],[class*=rose-],[class*=amber-],[class*=emerald-])]:text-site-ink2 dark:[&>svg.lucide:not([class*=red-],[class*=rose-],[class*=amber-],[class*=emerald-])]:text-zinc-100"
          >
            <RoughFilter />
            {icon}
          </span>
        )}
        <h2 id={ctx?.titleId} className="truncate font-display text-[22px] font-normal leading-tight tracking-[-0.015em] text-site-ink2 dark:text-zinc-100">{title}</h2>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-site-ink/70 transition-colors hover:bg-site-ink/[0.05] hover:text-site-ink dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-200"
        aria-label="Close"
      >
        <X className="h-[18px] w-[18px]" strokeWidth={1.6} />
      </button>
    </div>
  );
}
