import type { ReactNode } from 'react';

/** Section title (Newsreader 22px) with a one-line description and an optional right-hand slot. */
export function SectionHeader({ title, children, right }: { title: string; children?: ReactNode; right?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.02em] text-[var(--text-primary)]">{title}</h2>
        {children && <p className="mt-1 text-[14px] leading-snug text-[var(--text-secondary)]">{children}</p>}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </header>
  );
}
