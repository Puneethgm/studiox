'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Tabs } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import { SECTIONS, type SettingsSection } from './sections';

/**
 * Section list: a plain 200px column on desktop, a scrollable row of chips under 1024px. Platform settings by default;
 * a business's Settings passes its own sections and base route (BusinessSettingsMenu).
 */
export function SettingsMenu({ sections = SECTIONS, base = '/admin/settings' }: { sections?: SettingsSection[]; base?: string } = {}) {
  const pathname = usePathname();
  const current = sections.find((s) => pathname.startsWith(`${base}/${s.slug}`))?.slug ?? sections[0]!.slug;
  return (
    <>
      <nav aria-label="Settings sections" className="mb-4 lg:hidden">
        <Tabs
          label="Settings sections"
          value={current}
          items={sections.map(({ slug, label, icon: Icon }) => ({ key: slug, label, icon: <Icon />, href: `${base}/${slug}` }))}
        />
      </nav>
      <nav aria-label="Settings sections" className="hidden lg:block">
        <ul className="sticky top-4 space-y-0.5">
          {sections.map(({ slug, label, icon: Icon }) => {
            const on = slug === current;
            return (
              <li key={slug}>
                <Link
                  href={`${base}/${slug}`}
                  aria-current={on ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center gap-2.5 rounded-xl px-3 text-[14px] transition-colors',
                    on
                      ? 'bg-white font-medium text-site-ink2 shadow-sm ring-1 ring-[var(--border-default)] dark:bg-zinc-900 dark:text-white'
                      : 'text-site-ink2/70 hover:bg-site-ink2/[.04] hover:text-site-ink2 dark:text-zinc-400 dark:hover:text-white',
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="truncate">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
