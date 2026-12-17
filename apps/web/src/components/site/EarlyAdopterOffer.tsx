'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { SUPPORT_EMAIL } from '@/lib/siteConfig';

/** On pages other than the landing page, remembers for this browser tab that the offer was shown, so it doesn't
 *  reappear on every click between pages. The landing page itself ignores this and shows it on every load. */
const SEEN_KEY = 'site:early-adopter-offer:v1';
const SHOW_AFTER_MS = 1500;
/** Pages where an offer pop-up would get in the way of reading (legal and account pages). */
const QUIET_PATHS = ['/privacy', '/terms', '/delete-account'];

const CLAIM_HREF = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Early adopter offer')}`;

/**
 * Pop-up for the early-adopter offer. On the landing page it opens a moment after every load or refresh; on other
 * public pages it opens once per browser tab. Closing it (button, backdrop, Escape, or claiming the offer) keeps it
 * closed until the next load. "Claim Your Offer" opens an email to support, so nothing here touches billing.
 */
export function EarlyAdopterOffer() {
  const pathname = usePathname();
  const quiet = QUIET_PATHS.some((p) => pathname?.startsWith(p));
  const landing = pathname === '/';
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false); // drives the fade-in once mounted
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const claimRef = useRef<HTMLAnchorElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Decide once per page load whether to show it.
  useEffect(() => {
    if (quiet) return;
    if (!landing) {
      let seen = false;
      try { seen = sessionStorage.getItem(SEEN_KEY) !== null; } catch { /* storage blocked: show it */ }
      if (seen) return;
    }
    const t = setTimeout(() => {
      returnFocus.current = document.activeElement as HTMLElement | null;
      setOpen(true);
    }, SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [quiet, landing]);

  const close = useCallback(() => {
    if (!landing) { try { sessionStorage.setItem(SEEN_KEY, String(Date.now())); } catch { /* ignore */ } }
    setShown(false);
    setOpen(false);
    returnFocus.current?.focus?.();
  }, [landing]);

  // While open: fade in, lock page scroll, move focus into the dialog, Escape closes, Tab stays inside.
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => setShown(true));
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    claimRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      const first = closeRef.current, last = claimRef.current;
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, close]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-site-ink/45 p-4 backdrop-blur-[2px] transition-opacity duration-300 motion-reduce:transition-none ${shown ? 'opacity-100' : 'opacity-0'}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="early-offer-title"
        aria-describedby="early-offer-body"
        className={`relative my-auto w-full max-w-[500px] rounded-[28px] border border-black/5 bg-site-paper p-6 shadow-[0_24px_80px_-12px_rgba(18,19,24,.45)] transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none sm:p-9 ${shown ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'}`}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={close}
          aria-label="Close offer"
          className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-site-ink2/70 transition-colors hover:bg-black/5 hover:text-site-ink2"
        >
          <X className="h-5 w-5" strokeWidth={1.8} />
        </button>

        <span className="inline-block rounded-full bg-site-accent/10 px-3 py-1 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-site-accent-dk">
          A special offer for early adopters*
        </span>

        <h2 id="early-offer-title" className="mt-4 pr-6 font-display text-[28px] leading-[1.1] tracking-[-0.025em] text-site-ink2 sm:text-[34px]">
          Experience the complete 1HeroSocial platform for just <em className="italic text-site-accent">SGD&nbsp;249/month.</em>
        </h2>

        <div id="early-offer-body" className="mt-4 space-y-3 text-[15px] leading-[1.55] text-site-ink2/75">
          <p className="font-medium text-site-ink2">Get full access to all Grow features for your first 4 months.</p>
          <p>
            That’s the complete platform — AI conversations, lead management, campaigns, member engagement, analytics and
            payments — at the Starter price.
          </p>
        </div>

        <a
          ref={claimRef}
          href={CLAIM_HREF}
          onClick={close}
          className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-full bg-site-accent px-6 text-[16px] font-medium text-white shadow-[0_1px_3px_rgba(0,0,0,.15)] transition-colors hover:bg-site-accent-dk focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-site-accent"
        >
          Claim Your Offer
        </a>
        <p className="mt-3 text-center text-[12.5px] italic text-site-ink2/60">*Limited-time offer. Get started today.</p>
      </div>
    </div>
  );
}
