// Pipeline status breakdown, laid out like the reference "Incidents by
// Severity" widget: icon + title + total top row, a big callout number
// with a pulsing-rings accent for the bucket that needs attention, then
// thin progress-bar rows (not thick pills) with the count/% right-aligned.

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, GitBranch } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { LeadStatus } from '@/lib/types';
import { LEAD_STATUS_LABELS } from '@/lib/types';

export interface FunnelStripProps {
  byStatus: Record<LeadStatus, number>;
  total: number;
  /** Studio id for the "Open pipeline →" link. */
  studioId: string;
  className?: string;
}

// Order matters: visual top-to-bottom of the funnel.
const ORDER: LeadStatus[] = ['new', 'contacted', 'trial_booked', 'paused', 'member', 'dropped'];

const COLORS: Record<LeadStatus, string> = {
  new:          '#0ea5e9', // sky
  contacted:    'var(--brand, #121318)',
  trial_booked: '#f59e0b', // amber
  paused:       '#6366f1', // indigo
  member:       '#10b981', // emerald
  dropped:      '#94a3b8', // slate
};

export function FunnelStrip({ byStatus, total, studioId, className }: FunnelStripProps) {
  const [hovered, setHovered] = useState<LeadStatus | null>(null);
  const max = Math.max(1, ...ORDER.map((s) => byStatus[s] ?? 0));
  // "New" leads are the pipeline's equivalent of the reference's
  // "critical, need action" callout — the bucket that actually needs a
  // human to do something about it, vs. the other statuses which are just
  // informational counts.
  const newCount = byStatus.new ?? 0;

  return (
    <div className={cn('', className)}>
      {/* Header row: icon + title on the left, total on the right. */}
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: 'var(--brand-soft, rgba(124,58,237,0.12))' }}>
            <GitBranch className="h-3.5 w-3.5" style={{ color: 'var(--brand, #121318)' }} />
          </span>
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-400">
            Pipeline Overview
          </h3>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-zinc-400">{total} total</span>
          <Link
            href={`/admin/studios/${studioId}/pipeline`}
            className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 transition-colors hover:text-brand-700 dark:text-brand-400"
          >
            Open pipeline
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Big callout: new leads needing follow-up, with the pulsing-rings
          accent next to it. */}
      <div className="mb-6 flex items-center gap-4">
        <div className="relative grid h-14 w-14 shrink-0 place-items-center" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="absolute rounded-full border-2"
              style={{
                borderColor: COLORS.new,
                opacity: 0.12 + i * 0.1,
                width: `${100 - i * 28}%`,
                height: `${100 - i * 28}%`,
                animation: `pulse-liquid ${3 + i}s ease-in-out infinite`,
              }}
            />
          ))}
          <span className="relative h-2.5 w-2.5 rounded-full" style={{ background: COLORS.new }} />
        </div>
        <div>
          <div className="text-3xl font-black tracking-tight" style={{ color: COLORS.new }}>
            {newCount}
          </div>
          <div className="text-xs font-semibold text-zinc-400">new leads need follow-up</div>
        </div>
      </div>

      <ul className="space-y-3">
        {ORDER.map((status) => {
          const count = byStatus[status] ?? 0;
          const pct = (count / max) * 100;
          const sharePct = total === 0 ? 0 : Math.round((count / total) * 100);
          return (
            <li key={status} className="flex items-center gap-3">
              <span className="w-24 shrink-0 truncate text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: COLORS[status] }} />
                {LEAD_STATUS_LABELS[status]}
              </span>
              <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
                <div
                  className="absolute inset-y-0 left-0 rounded-full transition-all duration-700 ease-out"
                  style={{ width: `${pct}%`, background: COLORS[status] }}
                />
              </div>
              <span className="shrink-0 text-right text-xs tabular-nums">
                <span className="font-semibold text-zinc-400">{sharePct}%</span>
                <span className="ml-1.5 w-6 font-black text-zinc-900 dark:text-white">{count}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
