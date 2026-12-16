import type { ReactNode } from 'react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';

// Card shell and row primitives matching the approved mockup
// (claude.ai/artifact/K5xmzDUQ7pWPuDnxNmwxmd) — built from this app's own
// real tokens (site-shadow-block, font-display, Badge) rather than the
// mockup's standalone CSS.

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="font-display text-[20px] font-normal text-site-ink2">{children}</h2>;
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`site-shadow-block rounded-[22px] bg-white ${className}`}>{children}</div>;
}

export function CardTitle({ children }: { children: ReactNode }) {
  return <div className="font-display text-[16px] font-normal text-site-ink2">{children}</div>;
}

/** One of the 4 AI-activity stat tiles: label, big number, a success-toned delta pill. */
export function StatTile({ label, value, delta }: { label: string; value: string; delta?: string }) {
  return (
    <Card className="flex flex-col gap-1.5 px-5 py-[18px]">
      <div className="text-[12.5px] text-site-ink/55">{label}</div>
      <div className="num font-sans text-[26px] font-semibold tabular-nums text-site-ink2">{value}</div>
      {delta && <Badge tone="success" className="w-fit">{delta}</Badge>}
    </Card>
  );
}

/** A thin progress track. A zero rate is an EMPTY track — never a sliver that reads as a small value. */
export function BarTrack({ pct, color }: { pct: number; color: string }) {
  const w = pct <= 0 || Number.isNaN(pct) ? 0 : Math.max(2, Math.min(100, Math.round(pct * 100)));
  return (
    <div className="h-2 overflow-hidden rounded-full bg-site-ink/[0.06]">
      <div className="h-full rounded-full" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}

/** One row of the AI activity breakdown: label/value above a thin lavender bar. */
export function ActivityBarRow({ label, value, pct }: { label: string; value: string; pct: number }) {
  return (
    <div>
      <div className="mb-[5px] flex justify-between text-[12.5px]">
        <span className="text-site-ink/55">{label}</span>
        <span className="num font-sans text-[13px] font-semibold tabular-nums text-site-ink2">{value}</span>
      </div>
      <BarTrack pct={pct} color="#B8CAF5" />
    </div>
  );
}

export function RowDivider() {
  return <div className="border-t border-[var(--border-default,#ece8e2)] pt-2.5" />;
}

/** Shared badge-tone picker for the handoff-rate pill: success when low, warning when elevated. */
export function toneForHandoff(rate: number): BadgeTone {
  return rate >= 0.12 ? 'warning' : 'success';
}

/** One figure in a StatStrip: what it is, the number, and what it is counted from. */
export interface StripStat { label: string; value: string; note: string }

/**
 * The headline figures as ONE ruled strip (not four separate boxes), each with the context that
 * makes the number readable — a number without its denominator or definition is a guess.
 */
export function StatStrip({ items }: { items: StripStat[] }) {
  return (
    <Card className="grid grid-cols-2 lg:grid-cols-4">
      {items.map((it, i) => (
        <div
          key={it.label}
          className={[
            'flex flex-col gap-1 px-5 py-[18px]',
            i % 2 === 1 ? 'border-l border-[var(--border-default,#ece8e2)]' : '',
            i >= 2 ? 'border-t border-[var(--border-default,#ece8e2)] lg:border-t-0' : '',
            i >= 1 ? 'lg:border-l lg:border-[var(--border-default,#ece8e2)]' : '',
          ].join(' ')}
        >
          <div className="text-[12.5px] text-site-ink/60">{it.label}</div>
          <div className="num font-sans text-[26px] font-semibold leading-tight tabular-nums text-site-ink2">{it.value}</div>
          <div className="text-[12px] leading-snug text-site-ink/55">{it.note}</div>
        </div>
      ))}
    </Card>
  );
}

export interface SplitPart { label: string; count?: number; share: number; color: string; note?: string }

/**
 * A whole split into its parts on ONE scale: a segmented bar plus a legend carrying each part's
 * count and share. The parts always add up to the whole, so nothing can look contradictory.
 */
export function SplitBar({ parts }: { parts: SplitPart[] }) {
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex h-3.5 overflow-hidden rounded-full bg-site-ink/[0.06]" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round(p.share * 100)}%`).join(', ')}>
        {parts.map((p) => (
          p.share > 0 ? <div key={p.label} style={{ width: `${p.share * 100}%`, background: p.color }} data-tip={`${p.label}\n${p.count !== undefined ? p.count.toLocaleString('en') + ' · ' : ''}${Math.round(p.share * 100)}%`} /> : null
        ))}
      </div>
      <ul className="flex flex-col gap-3">
        {parts.map((p) => (
          <li key={p.label} className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} aria-hidden />
              <span className="text-site-ink/80">{p.label}</span>
            </span>
            <span className="num shrink-0 font-sans tabular-nums text-site-ink2">
              {p.count !== undefined && <span className="mr-2 text-site-ink/55">{p.count.toLocaleString('en')}</span>}
              <span className="font-semibold">{Math.round(p.share * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
