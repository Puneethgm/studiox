import { AREA, GRID, PANEL } from './gridLayout';

const bar = 'rounded-md bg-site-ink/[.07]';

/** The page while it loads: the line under the title, the tabs, the summary, the gateway card, the ledger rows and the link card. */
export function PaymentsSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading payments" className="animate-pulse space-y-5 pb-4">
      <div className="px-2 pt-5"><div className={`h-4 w-[420px] max-w-full ${bar}`} /></div>
      <div className="h-10 w-[220px] rounded-full bg-site-ink/[.06]" />
      <div className={GRID}>
        <div className={`${PANEL} ${AREA.summary}`}>
          <div className="grid gap-5 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-3">
                <div className={`h-4 w-24 ${bar}`} /><div className={`h-7 w-32 ${bar}`} /><div className={`h-4 w-28 ${bar}`} />
              </div>
            ))}
          </div>
        </div>
        <div className={`${PANEL} ${AREA.gateway}`}>
          <div className={`h-6 w-40 ${bar}`} />
          <div className="mt-4 h-[160px] rounded-[14px] bg-site-ink/[.06]" />
          <div className="mt-4 flex gap-2"><div className="h-6 w-24 rounded-full bg-site-ink/[.06]" /><div className="h-6 w-28 rounded-full bg-site-ink/[.06]" /></div>
          <div className="mt-4 h-10 rounded-full bg-site-ink/[.06]" />
        </div>
        <div className={`${PANEL} ${AREA.ledger}`}>
          <div className="flex flex-wrap items-center justify-between gap-3"><div className={`h-7 w-28 ${bar}`} /><div className="h-10 w-[340px] max-w-full rounded-full bg-site-ink/[.06]" /></div>
          <div className="mt-4 h-9 w-full max-w-[360px] rounded-[12px] bg-site-ink/[.06]" />
          <div className="mt-4 space-y-2">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-[52px] rounded-lg bg-site-ink/[.05]" />)}</div>
        </div>
        <div className={`${PANEL} ${AREA.link}`}>
          <div className={`h-6 w-52 ${bar}`} />
          <div className={`mt-3 h-4 w-full ${bar}`} /><div className={`mt-2 h-4 w-3/4 ${bar}`} />
          <div className="mt-4 h-9 rounded-[12px] bg-site-ink/[.06]" />
        </div>
      </div>
    </div>
  );
}
