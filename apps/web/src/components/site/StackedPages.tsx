'use client';

import { Fragment, useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';

// Stack of paper pages: on md+ every page is
// `sticky bottom` with a z-index that falls page by page, so later pages wait pinned at the bottom of the
// screen, tucked under the current one and slightly turned, like a pile of blank sheets. As the page above
// scrolls away the next one is uncovered: it straightens and its contents fade in. Mobile: a plain column.

export type StackPage = { key: string; content: React.ReactNode };

const TILT = [0, -1.6, 1.2, -0.9, 1.4, -1.1];

function Page({ i, count, children }: { i: number; count: number; children: React.ReactNode }) {
  const still = useReducedMotion();
  // Zero-height marker in normal flow just before the page: unlike the sticky page it never pins, so it tracks
  // where the page really is. A 632px page pinned 5vh up on a 900px screen is fully uncovered when its marker
  // reaches ~25%, so the fade runs from 65% to 25%.
  const mark = useRef<HTMLSpanElement>(null);
  const { scrollYProgress: p } = useScroll({ target: mark, offset: ['start 65%', 'start 25%'] });
  const rotate = useTransform(p, [0, 1], [TILT[i % TILT.length]!, 0]);
  const scale = useTransform(p, [0, 1], [0.975, 1]);
  const ink = useTransform(p, [0, 1], [0, 1]);
  const animate = !still && i > 0;
  return (
    <>
      <span ref={mark} aria-hidden="true" className="block h-0" />
      <motion.article
        style={{ zIndex: count - i, ...(animate ? { rotate, scale } : {}) }}
        className="site-shadow-block relative mb-5 rounded-[28px] bg-white text-left last:mb-0 md:sticky md:bottom-[5vh] md:mb-0"
      >
        {/* one shared min height on md+ so the waiting pages line up behind the current one (a taller sheet
            pinned by its bottom edge would poke out above it); content is centred inside */}
        <motion.div style={animate ? { opacity: ink } : undefined} className="p-6 sm:p-9 md:flex md:min-h-[632px] md:items-center lg:p-12">{children}</motion.div>
      </motion.article>
    </>
  );
}

/** Renders pages as a scroll-driven stack. Keep the page count small (3–6). */
export function StackedPages({ pages }: { pages: StackPage[] }) {
  return (
    <div className="relative mx-auto max-w-[1080px]">
      {pages.map((pg, i) => <Fragment key={pg.key}><Page i={i} count={pages.length}>{pg.content}</Page></Fragment>)}
    </div>
  );
}
