'use client';

// "{Section} / {name}" in the top bar's title place, for a page only it can name (a campaign, a decision tree). It goes into the
// bar's left slot, and AppShell hides the section title while it is there. The name is one line, with the full name on hover when cut.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { HeaderActionsLeft } from '@/components/HeaderActions';
import { Tooltip } from '@/components/ui/Tooltip';

function Name({ name }: { name: string }) {
  const [el, setEl] = useState<HTMLHeadingElement | null>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    if (!el) return;
    const check = () => setCut(el.scrollWidth > el.clientWidth);
    check();
    const seen = new ResizeObserver(check);
    seen.observe(el);
    return () => seen.disconnect();
  }, [el, name]);
  const title = <h1 ref={setEl} className="min-w-0 truncate font-display text-[22px] font-normal leading-tight tracking-[-0.02em] text-site-ink2 xl:text-[24px] dark:text-white">{name}</h1>;
  return cut ? <Tooltip label={name} side="bottom">{title}</Tooltip> : title;
}

export function TopBarCrumb({ href, section, name }: { href: string; section: string; name: string }) {
  return (
    <HeaderActionsLeft>
      <span className="hidden shrink-0 items-center gap-3 text-[15px] text-[var(--text-secondary)] sm:flex">
        <Link href={href} className="rounded outline-none transition-colors hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-site-ink/30">{section}</Link>
        <span aria-hidden="true">/</span>
      </span>
      <Name name={name} />
    </HeaderActionsLeft>
  );
}
