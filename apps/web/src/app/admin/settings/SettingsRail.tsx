'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { SECTIONS } from './sections';
import type { Captions } from './railCaptions';

const DOT = { rose: 'bg-site-pulse', mint: 'bg-emerald-500' };

/**
 * Platform settings' section list: each name with its live status underneath. A 210px column on desktop; under 1024px
 * the same rows become a sideways-scrolling row of chips. (A business's own Settings keeps the plain SettingsMenu.)
 */
export function SettingsRail({ captions }: { captions: Captions }) {
  const pathname = usePathname();
  const current = SECTIONS.find((s) => pathname.startsWith(`/admin/settings/${s.slug}`))?.slug ?? SECTIONS[0]!.slug;
  const rows = useRef<HTMLUListElement>(null);

  // On a phone the open section's chip may start off-screen: bring it into the row (the page itself doesn't move).
  useEffect(() => {
    const row = rows.current;
    const chip = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
    const out = chip.getBoundingClientRect(), box = row.getBoundingClientRect();
    if (out.left < box.left || out.right > box.right) row.scrollLeft += out.left - box.left - 4;
  }, [current, captions]);

  return (
    <nav aria-label="Settings sections" className="mb-4 min-w-0 lg:mb-0 lg:border-r lg:border-[var(--border-default)] lg:pr-3">
      <ul ref={rows} className="flex gap-2 overflow-x-auto p-0.5 no-scrollbar lg:sticky lg:top-3 lg:block lg:space-y-1 lg:overflow-visible lg:p-0">
        {SECTIONS.map(({ slug, label, icon: Icon }) => {
          const on = slug === current;
          const caption = captions[slug];
          return (
            <li key={slug} className="shrink-0 lg:shrink">
              <Link
                href={`/admin/settings/${slug}`}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'flex h-11 items-center gap-2.5 rounded-[10px] pl-2.5 pr-3 outline-none ring-1 transition-colors focus-visible:ring-2 focus-visible:ring-site-ink2/30',
                  on
                    ? 'bg-white shadow-sm ring-[var(--border-default)] dark:bg-zinc-900'
                    : 'ring-[var(--border-default)] hover:bg-site-ink2/[.04] lg:ring-transparent dark:hover:bg-white/5',
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0 text-site-ink2 dark:text-zinc-200" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium leading-4 text-site-ink2 dark:text-white">{label}</span>
                  <span className="flex h-4 items-center gap-1.5 whitespace-nowrap text-[13px] leading-4 text-[var(--text-secondary)]">
                    {caption?.dot && <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT[caption.dot])} />}
                    {caption?.text}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
