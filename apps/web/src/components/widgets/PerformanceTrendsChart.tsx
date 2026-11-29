// True 3D grouped column chart for daily performance — same Highcharts
// highcharts-3d technique (options3d + plotOptions.column.depth) as
// InfAIra Twin's apps_frontend SiteIncidentsWidget
// (src/microservices/incident-management/components/dashboard/widgets/SiteIncidentsWidget.tsx),
// not a CSS transform or hand-rolled SVG trick.

'use client';

import { useMemo } from 'react';
import Highcharts from 'highcharts';
import 'highcharts/highcharts-3d';
import HighchartsReact from 'highcharts-react-official';
import type { DailyAnalyticsPoint } from '@/lib/types';

export interface PerformanceTrendsChartProps {
  data: DailyAnalyticsPoint[];
}

function formatDate(v: string): string {
  const d = new Date(v + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function PerformanceTrendsChart({ data }: PerformanceTrendsChartProps) {
  const options: Highcharts.Options = useMemo(
    () => ({
      chart: {
        type: 'column',
        backgroundColor: 'transparent',
        options3d: { enabled: true, alpha: 15, beta: 15, depth: 50, viewDistance: 25 },
        height: 240,
        style: { fontFamily: 'inherit' },
      },
      title: { text: undefined },
      credits: { enabled: false },
      xAxis: {
        categories: data.map((d) => formatDate(d.date)),
        labels: { style: { fontSize: '11px', color: '#a1a1aa' } },
        lineColor: 'rgba(0,0,0,0.08)',
      },
      yAxis: {
        title: { text: undefined },
        allowDecimals: false,
        labels: { style: { fontSize: '11px', color: '#a1a1aa' } },
        gridLineColor: 'rgba(0,0,0,0.06)',
      },
      legend: { itemStyle: { fontSize: '11px', fontWeight: '600' } },
      tooltip: { shared: true },
      plotOptions: {
        column: { depth: 25 },
      },
      series: [
        { type: 'column', name: 'Leads', data: data.map((d) => d.connectedLeads), color: '#0ea5e9' },
        { type: 'column', name: 'Conversions', data: data.map((d) => d.convertedLeads), color: '#10b981' },
      ],
    }),
    [data],
  );

  return <HighchartsReact highcharts={Highcharts} options={options} />;
}
