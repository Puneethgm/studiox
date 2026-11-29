'use client';

import { useEffect } from 'react';

/**
 * Fades `[data-reveal]` sections and staggers `[data-stagger]` card rows in as they enter the viewport.
 * Opt-in via the `js-reveal` class, so visitors without JS see everything.
 */
export function useReveal() {
  useEffect(() => {
    document.documentElement.classList.add('js-reveal');
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); } }),
      { rootMargin: '0px 0px -12% 0px' },
    );
    const SEL = '[data-reveal], [data-stagger]';
    const watch = (el: Element) => { if (!el.classList.contains('is-visible')) io.observe(el); };
    document.querySelectorAll(SEL).forEach(watch);
    // Sections rendered after mount (Fast Refresh, re-mounted components) must be observed too,
    // otherwise they keep the hidden starting state and the section "vanishes".
    const mo = new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => {
      if (!(n instanceof Element)) return;
      if (n.matches(SEL)) watch(n);
      n.querySelectorAll(SEL).forEach(watch);
    })));
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); document.documentElement.classList.remove('js-reveal'); };
  }, []);
}
