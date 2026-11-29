// The heading row and the "View all … →" link the cards on Campaign detail share.
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/cn';

export function DetailCard({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card noPadding className={cn('min-w-0 [&>div]:flex [&>div]:h-full [&>div]:flex-col [&>div]:p-5', className)}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.01em] text-site-ink2">{title}</h2>
        {aside}
      </div>
      {children}
    </Card>
  );
}

export function ViewAll({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="-mx-1.5 inline-flex h-8 items-center gap-1.5 rounded-full px-1.5 text-[14px] font-medium text-site-ink2 outline-none transition-colors hover:bg-site-ink/[.05] focus-visible:ring-2 focus-visible:ring-site-ink/30">
      {children} <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  );
}
