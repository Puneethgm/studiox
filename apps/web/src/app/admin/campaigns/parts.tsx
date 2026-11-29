'use client';

// Pieces of the Campaigns table that the super-admin page and the business page share, so both look and behave the same:
// the URL-state helper, the toolbar controls, the cell contents and the "copy by hand" dialog.

import { ExternalLink, Link2, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { TextField } from '@/components/ui/Field';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import type { Campaign } from '@/lib/types';
import { SORTS, barPct, type SortKey, type StatusFilter } from './data';

/** Row and header classes every Campaigns table shares; each view adds its own `grid-cols-*` (mobile and lg/xl). */
export const ROW_CLASS = 'grid cursor-pointer items-center gap-x-4 gap-y-1.5 border-b border-[var(--border-default)] px-4 py-3.5 text-[15px] transition-colors last:border-b-0 hover:bg-site-ink/[.03] lg:min-h-[60px] lg:py-2';
export const HEADER_CLASS = 'hidden gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid';

/** Put a filter in the address without asking the server for the page again. State must be null: Next only syncs useSearchParams for those calls. */
export function setParams(patch: Record<string, string | null>, keepPage = false) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(patch)) { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); }
  if (!keepPage) url.searchParams.delete('page');
  window.history.replaceState(null, '', url);
}

/** The search box's text, written to `?q=` 250ms after typing stops. */
export function useSearchText(initial: string) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    const t = setTimeout(() => {
      if (text.trim() !== (new URL(window.location.href).searchParams.get('q') ?? '')) setParams({ q: text.trim() || null });
    }, 250);
    return () => clearTimeout(t);
  }, [text]);
  return [text, setText] as const;
}

// ───────── Toolbar ─────────

export function StatusTabs({ value, counts, disabled }: { value: StatusFilter; counts: { all: number; active: number; inactive: number }; disabled?: boolean }) {
  return (
    <Tabs<StatusFilter>
      size="lg" label="Campaign status" value={value}
      onChange={(k) => setParams({ status: k === 'all' ? null : k })}
      items={[
        { key: 'all', label: 'All', count: counts.all, disabled },
        { key: 'active', label: 'Active', count: counts.active, disabled },
        { key: 'inactive', label: 'Inactive', count: counts.inactive, disabled },
      ]}
    />
  );
}

export function SortSelect({ value, disabled }: { value: SortKey; disabled?: boolean }) {
  return (
    <Select aria-label="Sort" fieldSize="lg" disabled={disabled} className="w-auto min-w-[176px] text-[15px] font-medium max-sm:w-full" value={value} onChange={(e) => setParams({ sort: e.target.value === 'newest' ? null : e.target.value as SortKey })}>
      {SORTS.map((s) => <option key={s.key} value={s.key}>Sort: {s.label}</option>)}
    </Select>
  );
}

export function SearchField({ text, onChange, disabled }: { text: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <TextField
      type="search" aria-label="Search campaigns" placeholder="Search campaigns" fieldSize="lg" disabled={disabled}
      shellClassName="w-full text-[15px] sm:w-[260px]" prefix={<Search className="ml-3.5 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />}
      value={text} onChange={(e) => onChange(e.target.value)}
    />
  );
}

// ───────── Cell contents (the wrappers with `role="cell"` and the order classes stay in each view) ─────────

/** Name (a link to the campaign, full text in a tooltip) over its lowercase slug. */
export function NameCell({ c, href }: { c: Campaign; href: string }) {
  return (
    <>
      <Link
        href={href} onClick={(e) => e.stopPropagation()}
        className="block rounded text-[16px] font-medium leading-6 text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30"
      >
        <Tooltip label={c.name}><span className="block truncate">{c.name}</span></Tooltip>
      </Link>
      <span className="block truncate font-mono text-[13px] leading-5 text-site-ink/60">/{c.slug.toLowerCase()}</span>
    </>
  );
}

export function StatusPill({ active }: { active: boolean }) {
  return <Badge tone={active ? 'success' : 'neutral'} className="h-6 px-3 text-[13px]">{active ? 'Active' : 'Inactive'}</Badge>;
}

/**
 * The lead count and its bar, scaled to the busiest campaign in view. A business's page draws it in ink with no bar at 0
 * (the space stays so numbers line up); `tint` is the platform page's: mint, with the empty track kept at 0.
 */
export function LeadsCell({ leads, maxLeads, tint }: { leads: number; maxLeads: number; tint?: boolean }) {
  return (
    <>
      <span className="w-7 text-right text-[16px] font-medium tabular-nums text-site-ink2">{leads}</span>
      <span aria-hidden="true" className="h-2 w-[56px] shrink-0 xl:w-[72px]">
        {(leads > 0 || tint) && <span className="block h-full overflow-hidden rounded-full bg-site-ink/[.08]"><span className={`block h-full rounded-full ${tint ? 'bg-site-fill-mint' : 'bg-site-ink/85'}`} style={{ width: `${barPct(leads, maxLeads)}%` }} /></span>}
      </span>
    </>
  );
}

/** "Copy link" and "Open page" icon buttons; both are disabled when the campaign has no share link. */
export function ActionButtons({ c, onCopy }: { c: Campaign; onCopy: (url: string) => void }) {
  return (
    <>
      <Tooltip label="Copy link">
        <span className="inline-flex"><IconButton size="md" className="[&>svg]:h-[18px] [&>svg]:w-[18px]" label="Copy link" title={undefined} disabled={!c.shareUrl} onClick={(e) => { e.stopPropagation(); onCopy(c.shareUrl); }}><Link2 /></IconButton></span>
      </Tooltip>
      <Tooltip label="Open page">
        <span className="inline-flex">
          {c.shareUrl
            ? <IconButton size="md" className="[&>svg]:h-[18px] [&>svg]:w-[18px]" label="Open page" title={undefined} href={c.shareUrl} target="_blank"><ExternalLink /></IconButton>
            : <IconButton size="md" className="[&>svg]:h-[18px] [&>svg]:w-[18px]" label="Open page" title={undefined} disabled><ExternalLink /></IconButton>}
        </span>
      </Tooltip>
    </>
  );
}

// ───────── Copy link ─────────

/** Fallback when the browser won't copy: the link, selected, ready for Ctrl/⌘+C. */
export function CopyFallbackDialog({ url, onClose }: { url: string | null; onClose: () => void }) {
  return (
    <Dialog open={url !== null} onClose={onClose} label="Copy link" widthClassName="max-w-[520px]">
      <DialogHeader title="Copy this link" onClose={onClose} />
      <div className="space-y-3 px-6 py-5">
        <Input readOnly aria-label="Campaign link" className="font-mono text-[13px]" value={url ?? ''} autoFocus onFocus={(e) => e.currentTarget.select()} />
        <p className="text-[13px] text-site-ink/60">Your browser blocked copying. Press Ctrl+C (⌘C on a Mac) to copy it.</p>
      </div>
    </Dialog>
  );
}

/** Copies a link and says "Link copied"; with no clipboard access (http, or blocked) it opens the dialog instead. Render `copyDialog` once in the view. */
export function useCopyLink() {
  const [url, setUrl] = useState<string | null>(null);
  async function copyLink(u: string) {
    try { await navigator.clipboard.writeText(u); toast('Link copied'); }
    catch { setUrl(u); }
  }
  return { copyLink, copyDialog: <CopyFallbackDialog url={url} onClose={() => setUrl(null)} /> };
}
