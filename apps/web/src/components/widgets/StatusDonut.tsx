// True 3D donut chart for the lead status distribution — Highcharts'
// highcharts-3d module (options3d + per-series depth), the same technique
// InfAIra Twin's apps_frontend uses for its "Incidents by type" donut
// (src/components/dashboard-page/CategoryDonutWidget.tsx), not a CSS
// transform or hand-rolled SVG trick.

'use client';

import { useMemo } from 'react';
import Highcharts from 'highcharts';
import 'highcharts/highcharts-3d';
import HighchartsReact from 'highcharts-react-official';
import { PieChart } from 'lucide-react';
import type { LeadStatus } from '@/lib/types';
import { LEAD_STATUS_LABELS } from '@/lib/types';
import { cn } from '@/lib/cn';

export interface StatusDonutProps {
  byStatus: Record<LeadStatus, number>;
  total: number;
  className?: string;
}

const ORDER: LeadStatus[] = ['new', 'contacted', 'trial_booked', 'paused', 'member', 'dropped'];

const COLORS: Record<LeadStatus, string> = {
  new:          '#0ea5e9',
  contacted:    '#7c3aed',
  trial_booked: '#f59e0b',
  paused:       '#6366f1',
  member:       '#10b981',
  dropped:      '#94a3b8',
};

export function StatusDonut({ byStatus, total, className }: StatusDonutProps) {
  const options: Highcharts.Options = useMemo(
    () => ({
      chart: {
        type: 'pie',
        backgroundColor: 'transparent',
        options3d: { enabled: true, alpha: 45 },
        height: 220,
        margin: [0, 0, 0, 0],
        style: { fontFamily: 'inherit' },
      },
      title: { text: undefined },
      credits: { enabled: false },
      tooltip: {
        pointFormatter: function (this: Highcharts.Point) {
          const pct = total > 0 ? Math.round(((this.y ?? 0) / total) * 100) : 0;
          return `<b>${this.y}</b> leads &middot; ${pct}%`;
        },
      },
      plotOptions: {
        pie: {
          innerSize: '55%',
          depth: 45,
          borderWidth: 1,
          borderColor: 'var(--bg-card, #fff)',
          dataLabels: { enabled: false },
          showInLegend: false,
          animation: false,
        },
      },
      series: [
        {
          type: 'pie',
          name: 'Leads',
          data: ORDER.filter((s) => (byStatus[s] ?? 0) > 0).map((s) => ({
            name: LEAD_STATUS_LABELS[s],
            y: byStatus[s] ?? 0,
            color: COLORS[s],
          })),
        },
      ],
    }),
    [byStatus, total],
  );

  return (
    <div className={cn('', className)}>
      {/* Same icon+title+total header row as FunnelStrip's "Pipeline
          Overview", matching the reference layout. */}
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: 'var(--brand-soft, rgba(124,58,237,0.12))' }}>
            <PieChart className="h-3.5 w-3.5" style={{ color: 'var(--brand, #7c3aed)' }} />
          </span>
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-400">
            Lead Distribution
          </h3>
        </div>
        <span className="text-xs font-semibold text-zinc-400">{total} total</span>
      </div>

      <div className="grid items-center gap-6 sm:grid-cols-[13rem,1fr]">
        <div className="relative">
          {total > 0 ? (
            <HighchartsReact highcharts={Highcharts} options={options} />
          ) : (
            <div className="grid h-[220px] place-items-center text-xs font-semibold text-zinc-400">No leads yet.</div>
          )}
          <div className="pointer-events-none absolute inset-0 top-[18px] grid place-items-center">
            <div className="text-center">
              <div className="text-3xl font-black tracking-tight text-zinc-900 dark:text-white">
                {total}
              </div>
              <div className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-400">
                Leads
              </div>
            </div>
          </div>
        </div>

        <ul className="space-y-3 text-sm">
          {ORDER.map((status) => {
            const count = byStatus[status] ?? 0;
            const sharePct = total === 0 ? 0 : Math.round((count / total) * 100);
            return (
              <li key={status} className="flex items-center justify-between gap-3 rounded-2xl bg-white/30 p-3 backdrop-blur-sm dark:bg-white/5">
                <span className="flex items-center gap-2.5 text-zinc-600 dark:text-zinc-300">
                  <span
                    aria-hidden
                    className="h-3 w-3 shrink-0 rounded-full shadow-sm"
                    style={{ background: COLORS[status], boxShadow: `0 2px 8px ${COLORS[status]}40` }}
                  />
                  <span className="truncate font-semibold">{LEAD_STATUS_LABELS[status]}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="font-black text-zinc-900 dark:text-white">{count}</span>
                  <span className="ml-1.5 text-xs font-semibold text-zinc-400">{sharePct}%</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
