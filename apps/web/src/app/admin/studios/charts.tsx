// Small server-rendered SVG charts for the Businesses overview. Hover/tap tooltips come from `data-tip`
// attributes, shown by <ChartTips> (ChartTips.tsx) which wraps the page.
// Colours are the theme's own (tailwind `site.*`), in the same chart language as the website's
// analytics window: ink lines with ink dots, lavender bars, panel pastels for categories. One colour per entity
// across the page: leads = lavender, conversations = ink, AI replies = ink line on mint (mint = AI reply).
// Light pastels are always paired with labels/values, and their swatches get a hairline ring so they read on white.

const SITE = { ink: '#030302', rose: '#F6B9CD', green: '#9BD8A9', yellow: '#FDE99B', coral: '#F9C3A8', lavender: '#B8CAF5', mint: '#CFEBD6', sand: '#EFE7D9' };

export const CHART = {
  ink: SITE.ink,
  leads: SITE.lavender,
  conversations: SITE.ink,
  aiLine: SITE.ink,
  aiArea: SITE.green,
  open: SITE.green,
  closed: SITE.sand,
  campaign: SITE.coral,
  plans: { starter: SITE.yellow, grow: SITE.green, scale: SITE.lavender, enterprise: SITE.rose, past_due: SITE.coral, canceled: SITE.sand } as Record<string, string>,
  otherPlan: SITE.sand,
  spark: 'rgba(3,3,2,.55)',
  grid: '#ECE8E2', // --border-default
  axis: '#6B6862', // --text-secondary
};

/** Ring split into segments with 2px white gaps (and a hairline edge so pale segments read on white). */
export function Donut({ parts, size = 120, stroke = 16, children }: { parts: { value: number; color: string; label: string }[]; size?: number; stroke?: number; children?: React.ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, total = parts.reduce((s, p) => s + p.value, 0);
  const gap = parts.filter((p) => p.value > 0).length > 1 ? 2.5 : 0;
  let at = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        <circle cx={size / 2} cy={size / 2} r={r + stroke / 2 - 0.5} fill="none" stroke="rgba(3,3,2,.07)" strokeWidth="1" />
        <circle cx={size / 2} cy={size / 2} r={r - stroke / 2 + 0.5} fill="none" stroke="rgba(3,3,2,.07)" strokeWidth="1" />
        {total === 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={SITE.sand} strokeWidth={stroke} />}
        {parts.map((p) => {
          if (!total || !p.value) return null;
          const len = (p.value / total) * c;
          const el = (
            <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={stroke}
              strokeDasharray={`${Math.max(len - gap, 0.5)} ${c}`} strokeDashoffset={-at} className="cursor-default transition-opacity hover:opacity-80"
              data-tip={`${p.label}\n${p.value} of ${total} (${Math.round((p.value / total) * 100)}%)`} />
          );
          at += len;
          return el;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** Single-series line with an area wash and point markers (AI replies per day). */
export function AreaLine({ values, labels, name }: { values: number[]; labels: string[]; name: string }) {
  const W = 240, H = 48, P = 6, max = Math.max(1, ...values);
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, values.length - 1);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" role="img" aria-label={`${name} per day`}>
      <defs><linearGradient id="ai-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={CHART.aiArea} stopOpacity=".55" /><stop offset="1" stopColor={CHART.aiArea} stopOpacity=".08" /></linearGradient></defs>
      <path d={`${line} L${x(values.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#ai-area)" />
      <path d={line} fill="none" stroke={CHART.aiLine} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      {values.length <= 14 && values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={CHART.aiLine} stroke="white" strokeWidth="1.5" />)}
      <HoverColumns n={values.length} x={x} top={0} bottom={H} tip={(i) => `${labels[i]}\n${name}: ${values[i]!.toLocaleString('en')}`} />
    </svg>
  );
}

/** Single-series columns (leads per day). */
export function Columns({ values, labels, name }: { values: number[]; labels: string[]; name: string }) {
  const W = 240, H = 48, max = Math.max(1, ...values), gap = values.length > 14 ? 2 : 6;
  const bw = (W - gap * (values.length - 1)) / values.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${name} per day`}>
      {values.map((v, i) => {
        const h = Math.max(3, (v / max) * (H - 4));
        return (
          <g key={i} className="group" data-tip={`${labels[i]}\n${name}: ${v}`}>
            <rect x={i * (bw + gap) - gap / 2} y="0" width={bw + gap} height={H} fill="transparent" />
            <rect x={i * (bw + gap)} y={H - h} width={bw} height={h} rx={Math.min(4, bw / 2)} fill={CHART.leads} fillOpacity={v ? 1 : 0.4} className="transition-opacity group-hover:opacity-75" />
          </g>
        );
      })}
    </svg>
  );
}

/** Tiny neutral trend line for a table row (the % beside it carries the up/down colour). */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const W = 80, H = 24, max = Math.max(1, ...values);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${(i * W) / Math.max(1, values.length - 1)},${H - 2 - (v / max) * (H - 4)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-6 w-20 shrink-0 overflow-visible" role="img" aria-label={label} data-tip={label}>
      <rect width={W} height={H} fill="transparent" />
      <path d={d} fill="none" stroke={CHART.spark} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Bars (leads) with a line over them (conversations) on one shared y-axis — the website's analytics-window chart. */
export function TrendChart({ bars, line, labels, width: W = 640 }: { bars: { name: string; values: number[] }; line: { name: string; values: number[] }; labels: string[]; width?: number }) {
  const H = 230, L = 40, R = 44, T = 18, B = 28;
  const raw = Math.max(1, ...bars.values, ...line.values);
  const step = niceStep(raw / 4), max = step * Math.ceil(raw / step);
  const n = labels.length, slot = (W - L - R) / n;
  const x = (i: number) => L + slot * (i + 0.5);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const every = Math.ceil(n / 8), bw = Math.min(28, slot * 0.6);
  const last = n - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" role="img" aria-label={`${bars.name}: ${bars.values.join(', ')}; ${line.name}: ${line.values.join(', ')}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={CHART.grid} strokeWidth="1" />
          <text x={L - 10} y={y(t) + 4} textAnchor="end" fontSize="12" fill={CHART.axis}>{t}</text>
        </g>
      ))}
      {labels.map((l, i) => ((i % every === 0 && last - i >= every / 2) || i === last) && (
        <text key={l} x={x(i)} y={H - 6} textAnchor="middle" fontSize="12" fill={CHART.axis}>{l}</text>
      ))}
      {bars.values.map((v, i) => (
        <rect key={i} x={x(i) - bw / 2} y={y(v)} width={bw} height={Math.max(0, y(0) - y(v))} rx={Math.min(4, bw / 2)} fill={CHART.leads} />
      ))}
      <path d={line.values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ')} fill="none" stroke={CHART.conversations} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      {n <= 14 && line.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={CHART.conversations} stroke="white" strokeWidth="1.5" />)}
      {/* End values: ink pill for the line, plain ink number above the last bar. */}
      <g transform={`translate(${x(last) + 20},${y(line.values[last] ?? 0)})`}>
        <rect x="0" y="-10" width="34" height="20" rx="10" fill={CHART.ink} />
        <text x="17" y="4" textAnchor="middle" fontSize="12" fontWeight="600" fill="white">{line.values[last] ?? 0}</text>
      </g>
      <text x={x(last)} y={y(bars.values[last] ?? 0) - 7} textAnchor="middle" fontSize="12" fontWeight="600" fill={CHART.ink}>{bars.values[last] ?? 0}</text>
      <HoverColumns n={n} x={x} top={T} bottom={H - B} tip={(i) => `${labels[i]}\n${line.name}: ${line.values[i] ?? 0}\n${bars.name}: ${bars.values[i] ?? 0}`} />
    </svg>
  );
}

/** One transparent hover column per day, with a faint guide line, carrying that day's tooltip. */
function HoverColumns({ n, x, top, bottom, tip }: { n: number; x: (i: number) => number; top: number; bottom: number; tip: (i: number) => string }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const left = i === 0 ? x(0) - (x(1) - x(0)) / 2 : (x(i - 1) + x(i)) / 2;
        const right = i === n - 1 ? x(i) + (x(i) - x(i - 1)) / 2 : (x(i) + x(i + 1)) / 2;
        return (
          <g key={i} className="group" data-tip={tip(i)}>
            <rect x={left} y={top} width={Math.max(1, right - left)} height={bottom - top} fill="transparent" />
            <line x1={x(i)} x2={x(i)} y1={top} y2={bottom} stroke={CHART.ink} strokeOpacity=".18" strokeDasharray="3 3" className="opacity-0 group-hover:opacity-100" />
          </g>
        );
      })}
    </>
  );
}

function niceStep(v: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= v) ?? 10 * p;
}
