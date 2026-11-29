'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Dialog, DialogHeader } from './Dialog';

/**
 * A right-hand sheet: the shared Dialog in its `right` placement plus a scrolling body and an optional footer.
 * 480px wide (560px with `wide`, 440px with `narrow`); full screen below 1024px, or below 640px with `fullBelow="sm"`.
 * `side="bottom"` is a sheet from the bottom edge instead: full width, 85% of the screen's height.
 * `bare` leaves out the title bar and the body's padding, for content that names itself (the account menu on a phone): `title`
 * is then only the sheet's name for screen readers, and a bottom sheet is as tall as what's in it.
 */
export function Sheet({ open, onClose, title, children, footer, wide, narrow, fullBelow = 'lg', side = 'right', bare }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; narrow?: boolean; fullBelow?: 'sm' | 'lg'; side?: 'right' | 'bottom'; bare?: boolean;
}) {
  // (Class names are written out in full: Tailwind can't see classes assembled from template strings.)
  // The bottom sheet is the same dialog, moved: it sits at the end of the row and slides up instead of in from the side.
  const bottom = '!h-[85dvh] !max-h-[85dvh] !w-full !max-w-none self-end !rounded-b-none !rounded-t-[20px] !slide-in-from-right-0 slide-in-from-bottom';
  const width = side === 'bottom' ? cn(bottom, bare && '!h-auto') : fullBelow === 'sm'
    ? cn('max-sm:max-w-none max-sm:!rounded-none', wide ? 'sm:max-w-[560px]' : narrow ? 'sm:max-w-[440px]' : 'sm:max-w-[480px]')
    : cn('max-lg:max-w-none max-lg:!rounded-none', wide ? 'lg:max-w-[560px]' : narrow ? 'lg:max-w-[440px]' : 'lg:max-w-[480px]');
  return (
    <Dialog open={open} onClose={onClose} placement="right" widthClassName={width} label={bare ? title : undefined}>
      {!bare && <DialogHeader title={title} onClose={onClose} />}
      <div className={cn('min-h-0 flex-1 overflow-y-auto', !bare && 'px-6 py-5')}>{children}</div>
      {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">{footer}</div>}
    </Dialog>
  );
}
