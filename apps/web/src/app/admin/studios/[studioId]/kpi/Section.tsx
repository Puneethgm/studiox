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

export function BarTrack({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-site-ink/[0.06]">
      <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, Math.round(pct * 100)))}%`, background: color }} />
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
