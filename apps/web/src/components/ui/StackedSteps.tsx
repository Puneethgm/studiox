'use client';

import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

// Blank sheets peeking out behind the front card: [x px, y px, rotation deg].
const SHEETS = [[-12, 14, -1.6], [8, 26, 1.1]] as const;

/**
 * The current step as a white paper card at the front, with the remaining steps peeking out behind it as blank
 * sheets (same paper-stack technique as the website's "How it works"). Changing `stepKey` straightens the new
 * sheet from a tilt and lifts it into place (0.9s). Static under reduced motion.
 */
export function StackedSteps({
  stepKey,
  behind,
  children,
  className,
}: {
  stepKey: string | number;
  /** How many blank sheets to show behind (remaining steps, max 2). */
  behind: number;
  children: ReactNode;
  className?: string;
}) {
  const still = useReducedMotion();
  const sheets = Math.max(0, Math.min(2, behind));
  return (
    <div className={cn('relative isolate', className)}>
      {SHEETS.slice(0, sheets).map(([x, y, r], i) => (
        <div
          key={i}
          aria-hidden
          className="site-shadow-sm absolute inset-0 rounded-[24px] bg-site-paper ring-1 ring-black/[.04] dark:bg-zinc-900"
          style={{ transform: `translate(${x}px, ${y}px) rotate(${r}deg)`, zIndex: -1 - i }}
        />
      ))}
      <motion.div
        key={stepKey}
        initial={still ? false : { opacity: 0, y: 28, rotate: 1.5 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ duration: 0.9, ease: [0.2, 0.9, 0.1, 1] }}
        className="site-shadow-block relative rounded-[24px] bg-white p-6 dark:bg-zinc-950 sm:p-8"
      >
        {children}
      </motion.div>
    </div>
  );
}
