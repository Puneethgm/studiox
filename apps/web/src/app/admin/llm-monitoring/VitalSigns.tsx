'use client';

import { CountUp } from '@/components/site/CountUp';
import { formatInt, formatMoney, formatRate, formatShare } from '@/lib/format';
import { cn } from '@/lib/cn';
import { isApprox, type Totals } from './selectors';
import { InfoTip, Panel } from './ui';

/** The headline sentence and the four vital signs for the range. */
export function VitalSigns({ totals: t, rangeLabel, className }: { totals: Totals; rangeLabel: string; className?: string }) {
  const none = t.calls === 0;
  const failing = !none && t.success / t.calls < 0.9;
  const { cost } = t;
  const costCaption = cost.estimatedUsd > 0 && cost.usd > 0
    ? `Real cost · ${formatShare(cost.estimatedUsd / cost.usd)} estimated`
    : cost.unpricedCalls > 0 ? `Real cost · ${formatInt(cost.unpricedCalls)} calls unpriced` : 'Real cost';

  return (
    <Panel className={cn('flex h-full flex-col justify-center px-5 py-4 sm:px-6', className)}>
      <h2 className="font-display text-[28px] font-normal leading-[1.1] tracking-[-0.02em] text-site-ink2 sm:text-[30px] min-[1440px]:text-[36px]">
        {none ? 'No AI calls in this period.'
          : failing ? <>{formatInt(t.calls)} AI calls, {formatInt(t.failed)} <em className="text-site-pulse">failing.</em></>
          : <>{formatInt(t.calls)} AI calls, {formatRate(t.success, t.calls)} <em className="text-site-pulse">succeeded.</em></>}
      </h2>

      <dl className="mt-3 grid grid-cols-2 gap-y-4 sm:grid-cols-[repeat(4,auto)] sm:justify-between">
        <Stat label="Calls" value={formatInt(t.calls)} caption={rangeLabel} />
        <Stat label="Success" value={none ? '—' : formatRate(t.success, t.calls, 1)}
          caption={none ? 'No calls yet' : <><span className={cn('mr-2 inline-block h-2.5 w-2.5 rounded-full', t.failed ? 'bg-site-pulse/80' : 'bg-site-green')} aria-hidden="true" />{t.failed ? `${formatInt(t.failed)} failed` : 'None failed'}</>} />
        <Stat label="Avg latency" value={none ? '—' : `${formatInt(t.avgLatencyMs)} ms`} caption="Request-weighted" />
        <Stat label="Cost" value={formatMoney(cost.usd, { approx: isApprox(cost) })}
          caption={<span className="inline-flex items-center gap-1"><span className="whitespace-nowrap">{costCaption}</span>
            <InfoTip label="About this cost">
              The cost the AI gateway reports for each call. An amount that starts with ~ includes estimated cost.
              {cost.unpricedCalls > 0 && ` ${formatInt(cost.unpricedCalls)} calls have no price recorded and aren’t counted.`}
            </InfoTip></span>} />
      </dl>
    </Panel>
  );
}

function Stat({ label, value, caption }: { label: string; value: string; caption: React.ReactNode }) {
  return (
    // Hairline dividers between blocks; 2×2 on phones, one row from `sm`.
    <div className="whitespace-nowrap border-l border-[var(--border-default)] px-4 max-sm:odd:border-l-0 max-sm:odd:pl-0 sm:px-3 sm:first:border-l-0 sm:first:pl-0 sm:last:pr-0 min-[1440px]:sm:px-5">
      <dt className="text-[13px] font-medium leading-5 text-site-ink/70 min-[1440px]:text-[14px]">{label}</dt>
      <dd>
        <span className="block text-[26px] font-bold leading-9 tracking-[-0.02em] text-site-ink2 tabular-nums min-[1440px]:text-[30px]"><CountUp value={value} /></span>
        <span className="block text-[12px] leading-5 text-site-ink/70 min-[1440px]:text-[14px]">{caption}</span>
      </dd>
    </div>
  );
}
