'use client';

import * as T from '@radix-ui/react-tooltip';
import type { ReactElement, ReactNode } from 'react';

/** A hover tooltip (ink bubble, 12px). The child is the trigger; it is not made focusable, so keep the same facts reachable elsewhere. */
export function Tooltip({ label, children, side = 'top', delay = 200, disabled = false }: {
  label: ReactNode;
  children: ReactElement;
  side?: 'top' | 'bottom' | 'right';
  /** How long the pointer rests before it shows, in ms. */
  delay?: number;
  /** Never shows, without remounting the child (for text that only sometimes needs it). */
  disabled?: boolean;
}) {
  return (
    <T.Provider delayDuration={delay} skipDelayDuration={100}>
      <T.Root open={disabled ? false : undefined}>
        <T.Trigger asChild>{children}</T.Trigger>
        <T.Portal>
          <T.Content side={side} sideOffset={6} collisionPadding={12} className="z-[130] max-w-[280px] rounded-[10px] [overflow-wrap:anywhere] bg-site-ink px-3 py-2 text-[12px] leading-[17px] text-white/90 shadow-card-hover">
            {label}
            <T.Arrow className="fill-site-ink" />
          </T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}
