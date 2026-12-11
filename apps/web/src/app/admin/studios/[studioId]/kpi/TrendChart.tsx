import type { AITrendPoint } from '@/lib/types';

// AI-replies trend chart — straight-segment line + soft fill + faint
// volume bars, same construction as the approved mockup
// (claude.ai/artifact/K5xmzDUQ7pWPuDnxNmwxmd): one SVG, viewBox-scaled so
// it's responsive without a resize observer.
const W = 560;
const H = 160;
const PAD = 6;

export function TrendChart({ points }: { points: AITrendPoint[] | undefined }) {
  if (!points || points.length === 0) return <p className="text-[13px] text-site-ink/55">No AI activity in this period.</p>;
  const values = points.map((p) => p.value);
  const max = Math.max(1, ...values) * 1.15;
  const stepX = (W - PAD * 2) / Math.max(1, points.length - 1);
  const xy = points.map((p, i) => [PAD + i * stepX, H - PAD - (p.value / max) * (H - PAD * 2)] as const);
  const linePath = `M${xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L')}`;
  const areaPath = `${linePath} L${(PAD + (points.length - 1) * stepX).toFixed(1)},${(H - PAD).toFixed(1)} L${PAD},${(H - PAD).toFixed(1)} Z`;
  const gridLines = [0.2, 0.45, 0.7, 0.95].map((f) => (H * f).toFixed(1));
  const barW = stepX * 0.42;
  const volumeBars = xy.map(([x], i) => {
    const bh = 10 + ((values[i] ?? 0) / max) * 14;
    return { x: (x - barW / 2).toFixed(1), y: (H - bh).toFixed(1), w: barW.toFixed(1), h: bh.toFixed(1) };
  });

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="AI replies trend">
        {gridLines.map((y) => (
          <line key={y} x1="0" y1={y} x2={W} y2={y} stroke="var(--border-default,#ece8e2)" strokeWidth="1" />
        ))}
        {volumeBars.map((v, i) => (
          <rect key={i} x={v.x} y={v.y} width={v.w} height={v.h} fill="rgba(3,3,2,.1)" />
        ))}
        <path d={areaPath} fill="rgba(184,202,245,.45)" stroke="none" />
        <path d={linePath} fill="none" stroke="#030302" strokeWidth="2" strokeLinejoin="round" />
        {xy.map(([x, y], i) => {
          const left = i === 0 ? x - stepX / 2 : (xy[i - 1]![0] + x) / 2;
          const right = i === xy.length - 1 ? x + stepX / 2 : (x + xy[i + 1]![0]) / 2;
          return (
            <g key={i} className="group" data-tip={`${points[i]!.label}\nAI replies: ${points[i]!.value.toLocaleString('en')}`}>
              <rect x={Math.max(0, left)} y="0" width={Math.max(1, right - left)} height={H} fill="transparent" />
              <line x1={x} x2={x} y1="0" y2={H} stroke="#030302" strokeOpacity=".18" strokeDasharray="3 3" className="opacity-0 group-hover:opacity-100" />
              <circle cx={x} cy={y} r="4" fill="#030302" stroke="white" strokeWidth="1.5" className="opacity-0 group-hover:opacity-100" />
            </g>
          );
        })}
      </svg>
      <div className="mt-1.5 flex justify-between text-[11px] text-site-ink/55">
        <span>{points[0]?.label}</span>
        <span>{points[points.length - 1]?.label}</span>
      </div>
    </>
  );
}
