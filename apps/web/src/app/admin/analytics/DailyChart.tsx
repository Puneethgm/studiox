'use client';

import { useEffect, useRef, useState } from 'react';
import { area, curveLinear, curveMonotoneX, line } from 'd3-shape';
import { formatDayMonth, parseDay } from '@/lib/datetime';

// Daily leads (area + line) and conversions (green line) on one y-axis, messages sent as faint bars on their own scale,
// and a crosshair tooltip. Two looks, one chart:
// · `analytics`: lavender + ink, straight lines, the bars in a strip underneath (a second panel, not a second axis).
// · `dashboard`: sky, smooth lines, the bars behind the plot (so the legend says they have their own scale).

export interface DayPoint { date: string; leads: number; conversions: number; messages: number }
const BASE = { conv: '#2F9E57', grid: '#ECE8E2', axis: '#6B6862' };
const LOOK = {
  analytics: { ...BASE, leadsName: 'Leads', leadsFill: '#B8CAF5', fillAt: 0.45, leadsLine: '#030302', msgs: 'rgba(3,3,2,.12)', plot: 176, strip: 30, gap: 26, curve: curveLinear, behind: false },
  dashboard: { ...BASE, leadsName: 'Connected leads', leadsFill: '#BBD5F8', fillAt: 0.55, leadsLine: '#6C9FE8', msgs: 'rgba(3,3,2,.08)', plot: 204, strip: 0, gap: 26, curve: curveMonotoneX, behind: true },
};
const L = 30, R = 10, T = 8;

const longUS = (s: string) => parseDay(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const longGB = (s: string) => `${parseDay(s).toLocaleDateString('en-GB', { weekday: 'short' })} ${formatDayMonth(s)}`;
function niceStep(v: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return [1, 2, 4, 5, 10].map((m) => m * p).find((s) => s >= v) ?? 10 * p;
}

export function DailyChart({ points, variant = 'analytics' }: { points: DayPoint[]; variant?: keyof typeof LOOK }) {
  const C = LOOK[variant];
  const dash = variant === 'dashboard';
  const PLOT = C.plot;
  const short = (s: string) => (dash ? formatDayMonth(s) : parseDay(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
  const long = dash ? longGB : longUS;
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = points.length;
  const raw = Math.max(1, ...points.map((p) => Math.max(p.leads, p.conversions)));
  const step = niceStep(raw / 4), max = step * Math.ceil(raw / step);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const mMax = Math.max(1, ...points.map((p) => p.messages));
  const x = (i: number) => L + (n <= 1 ? (w - L - R) / 2 : (i * (w - L - R)) / (n - 1));
  const y = (v: number) => T + (1 - v / max) * (PLOT - T);
  const path = (k: 'leads' | 'conversions') => line<DayPoint>().x((_, i) => x(i)).y((p) => y(p[k])).curve(C.curve)(points) ?? '';
  const filled = area<DayPoint>().x((_, i) => x(i)).y0(y(0)).y1((p) => y(p.leads)).curve(C.curve)(points) ?? '';
  const H = PLOT + C.gap + C.strip + 4;
  const bottom = C.behind ? PLOT : PLOT + C.gap + C.strip; // where the message bars stand
  const barRoom = C.behind ? (PLOT - T) * 0.8 : C.strip;
  const bw = Math.max(2, Math.min(14, ((w - L - R) / Math.max(1, n)) * 0.55));
  const every = Math.max(1, Math.ceil(n / (dash ? Math.max(3, Math.floor((w - L - R) / 68)) : 7)));
  // The last day is always labelled; on the dashboard a regular label that would run into it is left out.
  const labelled = (i: number) => i === n - 1 || (i % every === 0 && (!dash || n - 1 - i >= every));
  const dots = dash ? n === 1 : n <= 31;
  const bars = points.map((p, i) => {
    const h = Math.max(p.messages ? 2 : 0, (p.messages / mMax) * barRoom);
    return <rect key={`m${i}`} x={x(i) - bw / 2} y={bottom - h} width={bw} height={h} rx={Math.min(3, bw / 2)} fill={C.msgs} />;
  });

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const i = n <= 1 ? 0 : Math.round(((e.clientX - r.left - L) / (w - L - R)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  }
  const hp = hover !== null ? points[hover] : undefined;

  return (
    <div ref={ref} className="relative">
      <svg width="100%" height={H} viewBox={`0 0 ${w} ${H}`} className="block overflow-visible" role="img"
        aria-label={`${C.leadsName}, conversions and messages per day, ${points[0] ? short(points[0].date) : ''} to ${points[n - 1] ? short(points[n - 1]!.date) : ''}`}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} stroke={C.grid} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={dash ? 13 : 12} fill={C.axis}>{t.toLocaleString('en')}</text>
          </g>
        ))}
        {C.behind && bars}
        <path d={filled} fill={C.leadsFill} fillOpacity={C.fillAt} />
        <path d={path('leads')} fill="none" stroke={C.leadsLine} strokeWidth="1.75" strokeLinejoin="round" />
        <path d={path('conversions')} fill="none" stroke={C.conv} strokeWidth="1.75" strokeLinejoin="round" />
        {dots && points.map((p, i) => <circle key={`l${i}`} cx={x(i)} cy={y(p.leads)} r="2.6" fill={C.leadsLine} />)}
        {dots && points.map((p, i) => <circle key={`c${i}`} cx={x(i)} cy={y(p.conversions)} r="2.6" fill={C.conv} />)}

        {/* Messages sent, on their own scale: a faint strip under the plot (analytics) */}
        {!C.behind && bars}
        {!C.behind && <line x1={L} x2={w - R} y1={bottom} y2={bottom} stroke={C.grid} />}
        {points.map((p, i) => labelled(i) && (
          <text key={`d${i}`} x={x(i)} y={PLOT + (dash ? 22 : 17)} textAnchor={n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle'} fontSize={dash ? 13 : 12} fill={C.axis}>{short(p.date)}</text>
        ))}

        {hp && hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={bottom} stroke="#030302" strokeOpacity=".25" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(hp.leads)} r="4.5" fill={C.leadsLine} stroke="white" strokeWidth="2" />
            <circle cx={x(hover)} cy={y(hp.conversions)} r="4.5" fill={C.conv} stroke="white" strokeWidth="2" />
          </g>
        )}
      </svg>

      {hp && hover !== null && (
        <div role="tooltip" className={`pointer-events-none absolute z-20 rounded-[12px] bg-white px-3 py-2.5 ${dash ? 'w-[188px] text-[14px] leading-5' : 'w-[164px] text-[13px] leading-[18px]'} text-site-ink2 shadow-[0_10px_24px_-8px_rgba(30,25,15,.28)] ring-1 ring-black/[0.06]`}
          style={{ top: Math.max(0, y(Math.max(hp.leads, hp.conversions)) - 92), left: x(hover) > w - 210 ? x(hover) - (dash ? 200 : 176) : x(hover) + 12 }}>
          <div className="mb-1 font-semibold">{long(hp.date)}</div>
          {([[C.leadsName, hp.leads, C.leadsFill, true], ['Conversions', hp.conversions, C.conv, false], ['Messages sent', hp.messages, C.msgs, true]] as const).map(([k, v, c, ring]) => (
            <div key={k} className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${ring ? 'ring-1 ring-black/15' : ''}`} style={{ background: c }} />
              <span className="flex-1 text-site-ink/70">{k}</span>
              <span className="font-semibold tabular-nums">{v.toLocaleString('en')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
