import { Check } from 'lucide-react';
import { formatDate, relativeLong } from '@/lib/datetime';
import { PANEL } from './gridLayout';
import { formatMoney, type summarize } from './logic';

type Sums = ReturnType<typeof summarize>;

/** Three plain stat blocks in one card, divided by hairlines: collected, outstanding and the last payment. */
export function Summary({ sums, currency, state }: { sums: Sums; currency: string; state: 'loading' | 'ready' | 'unavailable' }) {
  const n = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
  if (state === 'loading') {
    return (
      <section aria-label="Summary" aria-busy="true" className={`${PANEL} animate-pulse`}>
        <div className="grid gap-5 sm:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="space-y-3"><div className="h-4 w-24 rounded bg-site-ink/[.07]" /><div className="h-7 w-32 rounded bg-site-ink/[.07]" /><div className="h-4 w-28 rounded bg-site-ink/[.07]" /></div>)}
        </div>
      </section>
    );
  }
  const off = state === 'unavailable';
  return (
    <section aria-label="Summary" className={PANEL}>
      <dl className="grid grid-cols-1 divide-y divide-site-ink/[0.09] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Stat first label="Collected" value={off ? '—' : formatMoney(sums.collected, currency)} caption={off ? 'Couldn’t load' : n(sums.paidCount, 'paid invoice')} />
        <Stat
          label="Outstanding" value={off ? '—' : formatMoney(sums.outstanding, currency)}
          caption={off ? 'Couldn’t load' : sums.outstanding > 0
            ? <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-site-yellow ring-1 ring-black/10" />{n(sums.openCount, 'open invoice')}</span>
            : <span className="flex items-center gap-1.5"><span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-site-mint text-site-ink2"><Check className="h-2.5 w-2.5" strokeWidth={3} /></span>Nothing outstanding</span>}
        />
        <Stat
          label="Last payment" value={off || sums.lastPaid === null ? '—' : formatDate(sums.lastPaid * 1000)}
          caption={off ? 'Couldn’t load' : sums.lastPaid === null ? 'No payments yet' : relativeLong(sums.lastPaid * 1000)}
        />
      </dl>
    </section>
  );
}

function Stat({ label, value, caption, first }: { label: string; value: string; caption: React.ReactNode; first?: boolean }) {
  return (
    <div className={`min-w-0 py-4 first:pt-0 last:pb-0 sm:px-5 sm:py-0 ${first ? 'sm:pl-0' : ''}`}>
      <dt className="text-[14px] text-site-ink/60">{label}</dt>
      <dd className="mt-1.5 truncate font-sans text-[26px] min-[1440px]:text-[30px] font-semibold leading-[1.1] tracking-[-0.02em] text-site-ink2 tabular-nums">{value}</dd>
      <dd className="mt-2 text-[13px] leading-[18px] text-site-ink/60">{caption}</dd>
    </div>
  );
}
