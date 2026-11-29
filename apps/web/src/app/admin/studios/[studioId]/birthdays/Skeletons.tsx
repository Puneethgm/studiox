// Placeholders shaped like the page: the status tabs and ten message rows (also shown while a view is loading).
export function RowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <>
      <div className="flex flex-wrap gap-2.5 px-4 pb-4">
        <div className="h-11 w-[520px] max-w-full rounded-full bg-site-ink/[.06]" />
      </div>
      <div className="border-t border-[var(--border-default)]">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0">
            <div className="h-7 w-7 rounded-lg bg-site-ink/[.07]" />
            <div className="h-4 w-40 rounded bg-site-ink/[.07]" />
            <div className="hidden h-4 w-36 rounded bg-site-ink/[.05] xl:block" />
            <div className="hidden h-4 w-64 rounded bg-site-ink/[.05] xl:block" />
            <div className="ml-auto h-6 w-20 rounded-full bg-site-ink/[.06]" />
            <div className="hidden h-8 w-48 rounded-full bg-site-ink/[.05] lg:block" />
          </div>
        ))}
      </div>
    </>
  );
}
