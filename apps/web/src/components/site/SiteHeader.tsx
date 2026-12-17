'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { SiteLogo } from './Logo';
import { SiteSound } from './SiteSound';
import { EarlyAdopterOffer } from './EarlyAdopterOffer';
import { PRODUCT } from '@/config/InfAIraSocial';

const LINKS = [
  { href: '/#features', label: 'Features' },
  { href: '/#how', label: 'How it works' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/about', label: 'About' },
];

/* ── Section links (/#features, /#how): arrive AT the section, not via the whole home page. The page
   lands half a screen short of the section and makes one short glide into place, so the section's own entrance
   (rise + card tilt) plays in front of the visitor and it settles fully formed, centred under the nav. ── */

const NAV_SPACE = 84; // floating nav + breathing room at the top of the screen
const ARRIVE_KEY = 'site:arrive'; // section requested from another page, picked up as the home page mounts
const GLIDE_MS = 1100;

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** What the visitor actually sees of a section: its content box (padding excluded) cut to any clipping ancestor
 *  (e.g. the hero, which crops the "See it live" window). Document coordinates. */
function visibleBox(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  let top = r.top + parseFloat(cs.paddingTop);
  let bottom = r.bottom - parseFloat(cs.paddingBottom);
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === 'hidden' || oy === 'clip') {
      const pr = p.getBoundingClientRect();
      top = Math.max(top, pr.top);
      bottom = Math.min(bottom, pr.bottom);
    }
  }
  return { top: top + window.scrollY, h: bottom - top };
}

/** Scroll position that centres the visible section under the nav (or puts its top just under the nav when it's
 *  taller than the screen). Read live, so late-loading images above don't throw it off. */
function stageY(el: HTMLElement) {
  const { top, h } = visibleBox(el);
  const room = window.innerHeight - NAV_SPACE;
  let y = h <= room ? top - NAV_SPACE - (room - h) / 2 : top - NAV_SPACE - 24;
  // Never stop with a heading half under the nav (e.g. the hero title above "See it live"): scroll it fully past.
  for (const hd of document.querySelectorAll('h1, h2')) {
    const b = hd.getBoundingClientRect();
    const hTop = b.top + window.scrollY, hBottom = b.bottom + window.scrollY;
    if (b.height && hTop < y + NAV_SPACE && hBottom > y) y = hBottom;
  }
  return Math.max(0, Math.min(y, document.documentElement.scrollHeight - window.innerHeight));
}

/** Jump to half a screen short of the section, then glide into place. Returns a cancel function. */
function arriveAt(el: HTMLElement) {
  const target = stageY(el);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { window.scrollTo(0, target); return () => {}; }
  const from = Math.max(0, target - Math.round(window.innerHeight * 0.5));
  window.scrollTo(0, from);
  const t0 = performance.now();
  let raf = 0;
  const stop = () => { cancelAnimationFrame(raf); off(); }; // the visitor takes over (wheel / touch / keys)
  const opts = { passive: true } as const;
  const off = () => { window.removeEventListener('wheel', stop); window.removeEventListener('touchstart', stop); window.removeEventListener('keydown', stop); };
  window.addEventListener('wheel', stop, opts); window.addEventListener('touchstart', stop, opts); window.addEventListener('keydown', stop);
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / GLIDE_MS);
    window.scrollTo(0, from + (stageY(el) - from) * easeOut(p));
    if (p < 1) raf = requestAnimationFrame(step); else off();
  };
  raf = requestAnimationFrame(step);
  return stop;
}

/** Takes over clicks on "/#section" links anywhere on the page (nav, mobile menu, footer). */
function useSectionLinks() {
  const router = useRouter();
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest('a');
      if (!a || a.target === '_blank') return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== '/' || url.hash.length < 2) return;
      e.preventDefault(); // capture phase, so next/link sees this and skips its own jump
      if (window.location.pathname === '/') {
        const el = document.getElementById(url.hash.slice(1));
        if (!el) return;
        history.pushState(null, '', url.hash);
        arriveAt(el);
      } else {
        sessionStorage.setItem(ARRIVE_KEY, url.hash);
        router.push('/', { scroll: false }); // no scroll-to-top: the home page positions itself before it paints
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [router]);

  // Arriving from another page: position before the first paint (layout effect), so the top of the home page
  // never flashes. The key is cleared a tick later, so dev Strict Mode's second run still finds it.
  useLayoutEffect(() => {
    if (window.location.pathname !== '/') return;
    const want = sessionStorage.getItem(ARRIVE_KEY);
    const el = want ? document.getElementById(want.slice(1)) : null;
    if (!want || !el) return;
    history.replaceState(null, '', want);
    const cancel = arriveAt(el);
    const t = setTimeout(() => sessionStorage.removeItem(ARRIVE_KEY), 0);
    return () => { cancel(); clearTimeout(t); };
  }, []);
}

/**
 * Floating glass navigation (spec: 52px tall, max 920px, 26px radius, white
 * gradient glass with a hairline gradient border, 4px backdrop blur, 16px
 * links 20px apart). Slides up 12px once the page is scrolled.
 */
/** `brand` forces the InfAIra Social identity (name + wordmark) independent of the global toggle. */
export function SiteHeader({ brand }: { brand?: 'infaira' } = {}) {
  const name = brand === 'infaira' ? 'InfAIraSocial' : PRODUCT.name;
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useSectionLinks();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <>
    <header
      className={`site-glass fixed inset-x-0 z-50 mx-auto w-[calc(100%-48px)] rounded-[26px] transition-[top] duration-500 ease-[cubic-bezier(.2,.9,.1,1)] md:w-[calc(100%-96px)] md:max-w-[920px] ${
        scrolled ? 'top-3' : 'top-[25px]'
      }`}
    >
      <SiteSound />
      <div className="flex h-[72px] items-center justify-between py-2 pl-5 pr-2">
        <Link href="/" aria-label={`${name} home`} className="shrink-0 text-site-ink2">
          {/* eslint-disable-next-line @next/next/no-img-element -- fixed brand artwork, not a page asset Next needs to optimize */}
          <img src="/logo-script.webp" alt={name} className="h-16 w-auto" />
        </Link>

        <nav className="hidden items-center gap-5 md:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="text-[16px] leading-[22px] tracking-[-0.02em] text-site-ink2 transition-colors duration-200 hover:text-site-ink2/60">
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <Link href="/login" className="hidden text-[16px] tracking-[-0.02em] text-site-ink2 transition-colors duration-200 hover:text-site-ink2/60 md:block">
            Log in
          </Link>
          <Link
            href="/pricing"
            className="hidden h-9 items-center rounded-full bg-site-ink2 px-3.5 text-[16px] font-medium text-white shadow-[0_1px_3px_rgba(0,0,0,.1),0_1px_2px_-1px_rgba(0,0,0,.1)] transition-all duration-200 hover:bg-black/80 sm:inline-flex"
          >
            Get started
          </Link>
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            className="grid h-9 w-9 place-items-center rounded-full text-site-ink2 hover:bg-white/60 md:hidden"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="site-in border-t border-white/60 px-2 pb-3 pt-2 md:hidden">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="block rounded-2xl px-4 py-3 text-[16px] text-site-ink2 hover:bg-white/60">
              {l.label}
            </Link>
          ))}
          <div className="mt-2 grid grid-cols-2 gap-2 px-2">
            <Link href="/login" onClick={() => setOpen(false)} className="rounded-full bg-white/70 px-4 py-3 text-center text-[15px] text-site-ink2">Log in</Link>
            <Link href="/pricing" onClick={() => setOpen(false)} className="rounded-full bg-site-ink2 px-4 py-3 text-center text-[15px] font-medium text-white">Get started</Link>
          </div>
        </div>
      )}
    </header>
    {/* A sibling, not a child: the header's blur would otherwise become the pop-up's positioning box. */}
    <EarlyAdopterOffer />
    </>
  );
}
