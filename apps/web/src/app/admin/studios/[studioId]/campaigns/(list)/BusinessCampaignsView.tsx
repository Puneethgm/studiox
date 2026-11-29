'use client';

// One business's campaigns: the super-admin Campaigns table (src/app/admin/campaigns) without the Business column, plus a Social column.
// While the business has ≤ 500 campaigns the page holds them all and filters in the browser (state lives in the URL:
// ?status=&sort=&q=&page=); above that it is plain server paging with the filters off (see page.tsx).

import { Megaphone, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { PAGE_SIZE, applyFilters, lastPage, parseFilters, parsePage, statusCounts } from '@/app/admin/campaigns/data';
import {
  ActionButtons, HEADER_CLASS, LeadsCell, NameCell, ROW_CLASS, SearchField, SortSelect, StatusPill, StatusTabs, setParams, useCopyLink, useSearchText,
} from '@/app/admin/campaigns/parts';
import { SiteIcon } from '@/components/site/SiteIcon';
import { BrandLogo } from '@/components/site/BrandLogo';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Pagination } from '@/components/ui/Pagination';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/datetime';
import type { Campaign } from '@/lib/types';
import { summarizeCampaigns, type Social } from './data';

// Same columns in the header and every row. 1280px+: all seven. 1024–1279px: no Offers / Created.
// Below 1024px each row is a small stacked item (name + status, then leads, social, actions).
const COLS = 'lg:max-xl:grid-cols-[minmax(0,2fr)_96px_140px_minmax(0,1.4fr)_84px] xl:grid-cols-[minmax(0,2.2fr)_100px_156px_72px_minmax(0,1.7fr)_128px_88px]';
const MOBILE_COLS = 'grid-cols-[auto_minmax(0,1fr)_auto]';

const count = (n: number, word: string) => `${n.toLocaleString('en-US')} ${n === 1 ? word : `${word}s`}`;

export function BusinessCampaignsView({ studioId, campaigns, total, mode, loadError, social, postsFailed }: {
  studioId: string; campaigns: Campaign[]; total: number; mode: 'all' | 'paged'; loadError: string | null;
  /** Social column data by campaign id (see data.ts). */
  social: Record<string, Social>;
  /** The social posts couldn't be loaded: the Social column is empty because of that, not because there are none. */
  postsFailed: boolean;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const paged = mode === 'paged';
  const base = `/admin/studios/${studioId}/campaigns`;
  const f = useMemo(() => ({ ...parseFilters(Object.fromEntries(sp)), business: '' }), [sp]); // one business: ignore ?business=
  const [text, setText] = useSearchText(f.q); // debounced → ?q=
  const { copyLink, copyDialog } = useCopyLink();

  const filtered = useMemo(() => (paged ? campaigns : applyFilters(campaigns, f)), [paged, campaigns, f]);
  const counts = useMemo(() => statusCounts(campaigns, f), [campaigns, f]);
  const sum = useMemo(() => summarizeCampaigns(campaigns), [campaigns]);
  const maxLeads = Math.max(0, ...filtered.map((c) => c.leadCount ?? 0));

  const shownTotal = paged ? total : filtered.length;
  const page = Math.min(parsePage(sp.get('page') ?? undefined) ?? 1, lastPage(shownTotal));
  const rows = paged ? filtered : filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const filtering = f.status !== 'all' || f.q !== '';

  function clearFilters() { setText(''); setParams({ status: null, q: null }); }

  const topName = sum.top?.name ?? '';
  const summary = paged ? count(total, 'campaign') : (
    <>
      {count(sum.total, 'campaign')} · {sum.active.toLocaleString('en-US')} active · {count(sum.leads, 'lead')} in total
      {sum.top && (
        <>
          {' · Most leads: '}
          <Tooltip label={topName}>
            <Link href={`${base}/${sum.top.id}`} className="inline-block max-w-[16ch] truncate rounded align-bottom underline underline-offset-2 outline-none hover:text-site-ink2 focus-visible:ring-2 focus-visible:ring-site-ink/30 sm:max-w-[32ch]">{topName}</Link>
          </Tooltip>
          {` (${sum.top.leadCount})`}
        </>
      )}
    </>
  );

  return (
    <div className="space-y-6 pb-4">
      <div className="space-y-1 px-2 pt-6">
        <p className="text-[15px] leading-5 text-site-ink/60">Each campaign has its own sign-up link you can share anywhere.</p>
        {!loadError && total > 0 && <p className="text-[15px] leading-6 text-site-ink/70">{summary}</p>}
      </div>

      <Card noPadding>
        {loadError ? (
          <ErrorState compact title="Couldn’t load the campaigns" error={new Error(loadError)} onRetry={() => router.refresh()} />
        ) : total === 0 ? (
          <EmptyState
            icon={<SiteIcon icon={Megaphone} className="h-9 w-9 dark:text-zinc-100" />}
            title="No campaigns yet."
            description="Create a campaign to get a sign-up link you can share."
            action={<Link href={`${base}/new`} className={buttonClass('primary', 'md')}><Plus className="h-4 w-4" />New campaign</Link>}
          />
        ) : (
          <>
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-2.5 p-4">
              <StatusTabs value={f.status} counts={counts} disabled={paged} />
              <div className="flex flex-1 flex-wrap items-center gap-2.5 sm:justify-end">
                <SortSelect value={f.sort} disabled={paged} />
                <SearchField text={text} onChange={setText} disabled={paged} />
              </div>
            </div>
            {paged && <p className="px-4 pb-3 text-[15px] text-site-ink/60">Filters, search and sort need the campaigns API to support them, which matters from 500 campaigns.</p>}
            {postsFailed && <p role="status" className="px-4 pb-3 text-[15px] text-site-ink/60">Couldn’t load the social posts, so the Social column is empty for now.</p>}

            {/* Table */}
            <div role="table" aria-label="Campaigns" aria-rowcount={shownTotal + 1} className="border-t border-[var(--border-default)]">
              <div role="row" className={cn(HEADER_CLASS, COLS)}>
                <span role="columnheader">Campaign</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Leads</span>
                <span role="columnheader" className="hidden text-right xl:block">Offers</span>
                <span role="columnheader">Social</span>
                <span role="columnheader" className="hidden xl:block">Created</span>
                <span role="columnheader" className="sr-only">Actions</span>
              </div>
              <div role="rowgroup">
                {rows.length === 0 ? (
                  <EmptyState
                    title="No campaigns match."
                    description="Try a different search, or clear the filters."
                    action={filtering ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
                  />
                ) : rows.map((c) => (
                  <Row key={c.id} c={c} href={`${base}/${c.id}`} social={social[c.id]} maxLeads={maxLeads} onCopy={copyLink} onOpen={(url) => router.push(url)} />
                ))}
              </div>
            </div>

            {rows.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={shownTotal} pageSize={PAGE_SIZE} page={page} /></div>}
          </>
        )}
      </Card>

      {copyDialog}
    </div>
  );
}

function Row({ c, href, social, maxLeads, onCopy, onOpen }: {
  c: Campaign; href: string; social: Social | undefined; maxLeads: number; onCopy: (url: string) => void; onOpen: (url: string) => void;
}) {
  const offers = c.fitnessPlans?.length ?? 0;
  const hasSocial = !!social && (social.brands.length > 0 || social.when !== null);
  return (
    // Cell order in the DOM = column order (Campaign, Status, Leads…); below 1024px `order-*` re-stacks them.
    // The whole row opens the campaign (mouse); the link in the first cell does the same for keyboards and "open in new tab".
    <div role="row" onClick={() => onOpen(href)} className={cn(ROW_CLASS, MOBILE_COLS, COLS)}>
      <div role="cell" className="order-1 col-span-2 min-w-0 lg:order-none lg:col-span-1">
        <NameCell c={c} href={href} />
      </div>

      <div role="cell" className="order-2 justify-self-end lg:order-none lg:justify-self-start">
        <StatusPill active={c.active} />
      </div>

      <div role="cell" className="order-3 flex items-center gap-2.5 lg:order-none">
        <LeadsCell leads={c.leadCount ?? 0} maxLeads={maxLeads} />
      </div>

      <div role="cell" className="hidden text-right text-[16px] tabular-nums text-site-ink2 xl:block">{offers > 0 ? offers : <span aria-label="None" className="text-site-ink/45">—</span>}</div>

      <div role="cell" className="order-4 min-w-0 lg:order-none">
        {hasSocial ? (
          <>
            {/* Official logos, never recoloured; the date line is the soonest scheduled post, else the latest published one. */}
            {social.brands.length > 0 && <span className="flex items-center gap-2">{social.brands.map((b) => <BrandLogo key={b} name={b} size={16} />)}</span>}
            {social.when && <span className="block truncate text-[14px] leading-5 text-site-ink/60">{social.when.kind}: {formatDate(social.when.at)}</span>}
          </>
        ) : <span aria-label="None" className="text-site-ink/45">—</span>}
      </div>

      <div role="cell" className="hidden whitespace-nowrap text-[15px] text-site-ink/70 xl:block">{formatDate(c.createdAt)}</div>

      <div role="cell" className="order-5 flex justify-end lg:order-none" onClick={(e) => e.stopPropagation()}>
        <ActionButtons c={c} onCopy={onCopy} />
      </div>
    </div>
  );
}
