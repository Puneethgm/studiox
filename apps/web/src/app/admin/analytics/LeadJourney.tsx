'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { curveBasis, line } from 'd3-shape';
import { Check } from 'lucide-react';
import { CountUp } from '@/components/site/CountUp';

// "The lead journey": a thin line through New → Contacted → Booked → Customer. Each stage is a ring node on the
// line (Customer is a filled check with a little burst), its label and count centred underneath. Rate chips sit on
// the line between nodes; a soft blurred colour wave glows beneath it; Paused and Dropped hang off a dashed curve.
// Pages use it through LeadJourneyCard.

/** `tip` replaces the tooltip's second line. */
export interface Stage { label: string; count: number; href: string; dot: string; tip?: string }
export interface SideStream { label: string; count: number; href: string; after: 1 | 2; tip?: string }

const LY = 26; // line y
const H = 132;
const X = [0.07, 0.36, 0.645, 0.93]; // node centres, as a share of the width
const mix = (a: string, b: string, pct: number) => `color-mix(in srgb, color-mix(in srgb, ${a}, ${b}) ${pct}%, white)`;
const tipOf = (s: { label: string; count: number; tip?: string }) => `${s.label}\n${s.tip ?? `${s.count.toLocaleString('en')} ${s.count === 1 ? 'lead' : 'leads'} · open the list`}`;

export function LeadJourney({ stages, rates, side }: { stages: [Stage, Stage, Stage, Stage]; rates: [string, string, string]; side: SideStream[] }) {
  const id = useId().replace(/:/g, '');
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1000);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const colors = stages.map((s) => s.dot);
  const xs = X.map((x) => x * w);
  // The glow: dips low between nodes and rises near each one.
  const wavePts: [number, number][] = [[xs[0]! - 60, LY + 30]];
  xs.forEach((x, i) => {
    wavePts.push([x, LY + 6]);
    if (i < 3) wavePts.push([(x + xs[i + 1]!) / 2, LY + 44]);
  });
  wavePts.push([xs[3]! + 60, LY + 30]);
  const wave = line().curve(curveBasis)(wavePts) ?? '';

  return (
    <div ref={ref} className="relative" style={{ height: H }}>
      <svg width="100%" height={H} viewBox={`0 0 ${w} ${H}`} preserveAspectRatio="none" className="absolute inset-0 overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={`g${id}`} x1={xs[0]} x2={xs[3]} y1="0" y2="0" gradientUnits="userSpaceOnUse">
            {colors.map((c, i) => <stop key={i} offset={i / 3} stopColor={c} />)}
          </linearGradient>
          <filter id={`b${id}`} filterUnits="userSpaceOnUse" x={-80} y={-40} width={w + 160} height={H + 80}><feGaussianBlur stdDeviation="12" /></filter>
        </defs>
        <path d={wave} fill="none" stroke={`url(#g${id})`} strokeWidth="24" strokeLinecap="round" opacity=".3" filter={`url(#b${id})`} />
        <g className="journey-draw">
          <line x1={xs[0]} x2={xs[3]} y1={LY} y2={LY} stroke={`url(#g${id})`} strokeWidth="4" strokeLinecap="round" />
        </g>
        {side.map((s) => {
          const x = xs[s.after]!;
          return <path key={s.label} d={`M${x + 14},${LY + 62} C${x + 14},${LY + 84} ${x + 26},${LY + 88} ${x + 56},${LY + 88}`} fill="none" stroke="rgba(3,3,2,.28)" strokeWidth="1.6" strokeDasharray="4 4" strokeLinecap="round" />;
        })}
      </svg>

      {stages.map((s, i) => {
        const last = i === 3;
        return (
          // The link carries the real count: the drawn one counts up from 0 only once it scrolls into view.
          <Link key={s.label} href={s.href} data-tip={tipOf(s)} aria-label={`${s.label}: ${s.count.toLocaleString('en')}`}
            className="group absolute z-10 flex -translate-x-1/2 flex-col items-center text-center"
            style={{ left: `${X[i]! * 100}%`, top: LY - 13 }}>
            {last ? (
              <span className="relative grid h-[26px] w-[26px] place-items-center rounded-full text-white shadow-[0_6px_14px_-6px_rgba(30,90,40,.55)] ring-[3px] ring-white transition-transform group-hover:scale-110" style={{ background: s.dot }}>
                <Check className="h-[14px] w-[14px]" strokeWidth={3} />
                {/* celebratory burst */}
                <svg viewBox="0 0 30 30" className="absolute -right-[20px] -top-[20px] h-[22px] w-[22px]" aria-hidden="true">
                  <g stroke={s.dot} strokeWidth="3" strokeLinecap="round"><path d="M6 20 13 7" /><path d="M10 25 26 16" /><path d="M9 22 18 14" opacity=".7" /></g>
                </svg>
              </span>
            ) : (
              <span className="mt-[2px] block h-[22px] w-[22px] rounded-full border-[5px] bg-white shadow-[0_3px_10px_-3px_rgba(30,25,15,.3)] ring-[3px] ring-white transition-transform group-hover:scale-110" style={{ borderColor: s.dot }} />
            )}
            <span className={`whitespace-nowrap text-[14px] text-site-ink/70 ${last ? 'mt-[6px]' : 'mt-[8px]'}`}>{s.label}</span>
            <span className="mt-0.5 text-[26px] min-[1440px]:text-[30px] font-semibold leading-none tracking-[-0.02em] text-site-ink2"><CountUp value={s.count.toLocaleString('en')} /></span>
          </Link>
        );
      })}

      {rates.map((r, i) => (
        <span key={r} className="absolute z-10 max-w-[112px] -translate-x-1/2 rounded-full px-3 py-0.5 text-center text-[13px] leading-4 text-site-ink2 shadow-[0_4px_12px_-4px_rgba(30,25,15,.18)] ring-1 ring-white"
          style={{ left: `${((X[i]! + X[i + 1]!) / 2) * 100}%`, bottom: H - LY - 5, background: mix(colors[i]!, colors[i + 1]!, 18) }}>
          {r}
        </span>
      ))}

      {side.map((s) => (
        <Link key={s.label} href={s.href} data-tip={tipOf(s)}
          className="absolute z-10 inline-flex h-7 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 text-[13px] text-site-ink2 shadow-[0_4px_12px_-4px_rgba(30,25,15,.18)] ring-1 ring-black/[0.05] transition-colors hover:bg-site-paper"
          style={{ left: xs[s.after]! + 58, top: LY + 88 }}>
          <span className="h-2 w-2 rounded-full bg-site-ink/20" />{s.label}<span className="font-semibold tabular-nums">{s.count.toLocaleString('en')}</span>
        </Link>
      ))}
    </div>
  );
}
