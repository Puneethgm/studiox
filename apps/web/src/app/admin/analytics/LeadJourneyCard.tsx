// The lead journey card, shared by Analytics and the business dashboard: a pill saying which period and who, the serif
// headline, three average times, the journey line and a footer. Colours, icons and sizes live here, so both pages look
// the same; each page only passes its own words, numbers and links.

import { CalendarDays, Star, Zap } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDuration } from '@/lib/datetime';
import { LeadJourney } from './LeadJourney';

/** A stage or side stream: its name, count and the list it opens. `tip` replaces the tooltip's second line. */
export interface JourneyCount { label: string; count: number; href: string; tip?: string }
/** An average time: its name and seconds ("—" when there is none). */
export type JourneyTime = [label: string, secs: number | undefined];

const DOTS = ['#7AAEF5', '#BC9CF0', '#F6CD4C', '#5DBB6E'] as const;
const ICONS = [Zap, CalendarDays, Star] as const;

export function LeadJourneyCard({ pill, period, headline, accent, times, stages, rates, paused, dropped, footer, empty, className }: {
  pill: string;
  /** The date range's name ("Last 30 days"), for the average times' tooltips. */
  period: string;
  headline?: string;
  /** The words that end the headline, set in pink italic. */
  accent?: string;
  times: [JourneyTime, JourneyTime, JourneyTime];
  stages: [JourneyCount, JourneyCount, JourneyCount, JourneyCount];
  rates: [string, string, string];
  paused: JourneyCount;
  dropped: JourneyCount;
  footer: React.ReactNode;
  /** Shown instead of the times and the line (a page with its own "no leads yet" message). */
  empty?: React.ReactNode;
  className?: string;
}) {
  const [a, b, c, d] = stages;
  return (
    <section className={cn('site-shadow-block rounded-[24px] bg-white px-5 pb-4 pt-5 sm:px-6', className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <span className="inline-flex h-7 max-w-full items-center rounded-full bg-site-butter px-3 text-[14px] font-medium text-site-ink"><span className="truncate">{pill}</span></span>
          {headline && (
            <h2 className="mt-2.5 font-display text-[28px] font-normal leading-[1.15] tracking-[-0.02em] text-site-ink2 sm:text-[30px] min-[1440px]:text-[36px]">
              {headline}{accent && <> <em className="text-site-pulse">{accent}</em></>}
            </h2>
          )}
        </div>
        {!empty && (
          <ul className="flex flex-wrap gap-2">
            {times.map(([label, secs], i) => {
              const Icon = ICONS[i]!;
              return (
                <li key={label} data-tip={`${label}\nAverage time, ${period.toLowerCase()}`} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white px-3 text-[14px] text-site-ink shadow-[0_3px_10px_-6px_rgba(30,25,15,.22)] ring-1 ring-black/[0.06]">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}
                  <span className="font-semibold tabular-nums">{secs && Number.isFinite(secs) && secs > 0 ? formatDuration(secs) : '—'}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {empty ?? (
        // Below 1024px the line keeps 720px and scrolls inside the card.
        <div className="-mx-2 mt-5 overflow-x-auto px-2 pb-1 lg:overflow-visible">
          <div className="min-w-[720px] lg:min-w-0">
            <LeadJourney
              stages={[{ ...a, dot: DOTS[0] }, { ...b, dot: DOTS[1] }, { ...c, dot: DOTS[2] }, { ...d, dot: DOTS[3] }]}
              rates={rates}
              side={[{ ...paused, after: 1 }, { ...dropped, after: 2 }]}
            />
          </div>
        </div>
      )}
      <p className="text-right text-[13px] text-site-ink/55">{footer}</p>
    </section>
  );
}
