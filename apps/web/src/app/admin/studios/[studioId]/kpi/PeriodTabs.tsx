'use client';

import { useRouter } from 'next/navigation';
import { cn } from '@/lib/cn';
import type { KPIPeriod } from '@/lib/types';

const TABS: { key: KPIPeriod; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'quarter', label: 'Quarter' },
  { key: 'year', label: 'Year' },
];

// Client-side nav (router.push), same pattern Pickers.tsx's range picker
// uses — a soft App Router navigation, not a full page reload, so the
// server component re-fetches and re-renders in place (task 5.3).
export function PeriodTabs({ studioId, active }: { studioId: string; active: KPIPeriod | null }) {
  const router = useRouter();
  return (
    <div className="flex items-center gap-0.5 rounded-full border border-zinc-200/70 bg-white p-0.5 shadow-[0_1px_2px_rgba(0,0,0,.06),0_1px_1px_rgba(0,0,0,.04)]">
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => router.push(`/admin/studios/${studioId}/kpi?period=${t.key}`)}
          className={cn(
            'rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
            t.key === active ? 'bg-[var(--accent,#121318)] text-[var(--accent-ink,#fff)]' : 'text-site-ink/55 hover:text-site-ink2',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
