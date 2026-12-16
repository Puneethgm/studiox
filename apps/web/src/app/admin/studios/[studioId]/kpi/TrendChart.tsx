import type { AITrendPoint } from '@/lib/types';

// AI-replies trend: a labelled line chart. The y-axis carries real values (0 / mid / max on a
// round scale) and the x-axis several dates, so a point can be read, not just seen. The plot's
// line and fill are one stretched SVG (non-scaling stroke); the dots, axes and hit areas are plain
// HTML so circles stay round and text is never distorted. Hover shows each point's exact value.

/** Round the top of the scale up to 1/2/5 × 10ⁿ so the gridlines land on readable numbers. */
function niceMax(v: number) {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const top = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
  return Math.ceil(top / 2) * 2; // even, so the middle gridline is a whole number too (never "2.5")
}

const H = 176;

export function TrendChart({ points }: { points: AITrendPoint[] | undefined }) {
  const total = (points ?? []).reduce((a, p) => a + p.value, 0);
  if (!points || points.length === 0 || total === 0) {
    return (
      <div className="flex h-[176px] flex-col items-center justify-center gap-1 rounded-[14px] bg-site-ink/[0.03] text-center">
        <p className="text-[13px] font-medium text-site-ink/70">No AI replies in this period</p>
        <p className="max-w-[34ch] text-[12px] text-site-ink/50">Replies the AI assistant sends will appear here, by day, week or month.</p>
      </div>
    );
  }

  const n = points.length;
  const top = niceMax(Math.max(...points.map((p) => p.value)));
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100); // % across the plot
  const y = (v: number) => 100 - (v / top) * 100; //            % down the plot
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(p.value).toFixed(2)}`).join(' ');
  const area = `${line} L${x(n - 1).toFixed(2)},100 L${x(0).toFixed(2)},100 Z`;
  const peakIdx = points.reduce((best, p, i) => (p.value > points[best]!.value ? i : best), 0);
  const ticks = [...new Set([0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round(((n - 1) * 3) / 4), n - 1])];
  const yTicks = [top, top / 2, 0];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[13px] text-site-ink/60">
          <span className="num font-sans text-[18px] font-semibold tabular-nums text-site-ink2">{total.toLocaleString('en')}</span> replies
        </span>
        <span className="text-[12.5px] text-site-ink/55">
          Busiest: <span className="font-medium text-site-ink/80">{points[peakIdx]!.label}</span> · <span className="num font-sans tabular-nums">{points[peakIdx]!.value.toLocaleString('en')}</span>
        </span>
      </div>

      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        {/* y-axis values, aligned to the gridlines */}
        <div className="num flex flex-col justify-between text-right font-sans text-[11px] tabular-nums text-site-ink/55" style={{ height: H }} aria-hidden>
          {yTicks.map((t) => <span key={t} className="-my-[7px] leading-[14px]">{t.toLocaleString('en')}</span>)}
        </div>

        <div>
          <div className="relative" style={{ height: H }} role="img" aria-label={`AI replies, ${total} in total, busiest ${points[peakIdx]!.label}`}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
              {[0, 50, 100].map((g) => (
                <line key={g} x1="0" x2="100" y1={g} y2={g} stroke="var(--border-default,#ece8e2)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              ))}
              <path d={area} fill="rgba(184,202,245,.4)" />
              <path d={line} fill="none" stroke="#030302" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>

            {points.map((p, i) => (
              <div key={i} className="group absolute top-0 h-full" style={{ left: `${x(i)}%`, width: `${100 / Math.max(1, n - 1)}%`, transform: 'translateX(-50%)' }} data-tip={`${p.label}\nAI replies: ${p.value.toLocaleString('en')}`}>
                <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-site-ink/20 opacity-0 group-hover:opacity-100" />
                <span
                  className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-site-ink ${i === peakIdx ? 'h-3 w-3' : 'h-2 w-2 opacity-70 group-hover:opacity-100'}`}
                  style={{ top: `${y(p.value)}%` }}
                />
              </div>
            ))}
          </div>

          {/* x-axis dates */}
          <div className="relative mt-2 h-4 text-[11px] text-site-ink/55" aria-hidden>
            {ticks.map((i, k) => (
              <span
                key={i}
                // The two in-between labels only fit on wider screens; first / middle / last always show.
                className={`absolute whitespace-nowrap ${k === 1 || k === 3 ? 'hidden sm:block' : ''}`}
                style={{ left: `${x(i)}%`, transform: k === 0 ? 'none' : i === n - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }}
              >
                {points[i]!.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
