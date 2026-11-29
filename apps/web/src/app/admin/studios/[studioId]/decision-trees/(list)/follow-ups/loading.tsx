// The line under the tabs, the start line and three step cards with the connectors between them, the shape of the Follow-ups tab.
export default function Loading() {
  const bar = 'rounded-md bg-site-ink/[.07]';
  const connector = <div className="ml-6 h-6 w-px bg-site-ink/[.12]" />;
  return (
    <div role="status" aria-busy="true" aria-label="Loading follow-ups" className="max-w-[760px] animate-pulse space-y-5">
      <div className="px-2"><div className={`h-4 w-[420px] max-w-full ${bar}`} /></div>
      <div>
        <div className="flex items-center gap-3 pl-[19px]"><div className="h-2.5 w-2.5 rounded-full bg-site-ink/[.12]" /><div className={`h-4 w-64 max-w-full ${bar}`} /></div>
        {[0, 1, 2].map((i) => (
          <div key={i}>
            {connector}
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
              <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-4 sm:px-6"><div className={`h-5 w-20 ${bar}`} /><div className="h-8 w-24 rounded-full bg-site-ink/[.06]" /></div>
              <div className="space-y-4 p-5 sm:p-6">
                <div className="flex gap-2"><div className="h-10 w-24 rounded-xl bg-site-ink/[.06]" /><div className="h-10 w-36 rounded-xl bg-site-ink/[.06]" /></div>
                <div className="h-24 w-full rounded-xl bg-site-ink/[.06]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
