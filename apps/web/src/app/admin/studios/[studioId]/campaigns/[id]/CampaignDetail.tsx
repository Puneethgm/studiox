'use client';

// Campaign detail (screen 20): the top bar's controls, the status line with the Live switch, and the cards. Each fact appears once.
import { ArrowUpRight, Copy, CopyPlus, MoreHorizontal, Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { StatusPill, useCopyLink } from '@/app/admin/campaigns/parts';
import { HeaderActions } from '@/components/HeaderActions';
import { TopBarCrumb } from '@/components/TopBarCrumb';
import { Button, buttonClass } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { PlainConfirm } from '@/components/ui/PlainConfirm';
import { Switch } from '@/components/ui/Switch';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import { formatDate, formatDateTime } from '@/lib/datetime';
import type { Campaign } from '@/lib/types';
import { EditDetailsSheet } from './EditDetailsSheet';
import { PlansCard } from './PlansCard';
import { RecentLeads } from './RecentLeads';
import { StageCard } from './StageCard';
import { shortLink, type CampaignLeads } from './data';
import { DetailCard } from './parts';
import { setCampaignLive, type CampaignRef } from './plans-actions';

function TopBarControls({ campaign: c, base, onCopy, onEdit }: { campaign: Campaign; base: string; onCopy: () => void; onEdit?: () => void }) {
  const url = c.shareUrl;
  const open = <><ArrowUpRight className="h-4 w-4" aria-hidden="true" />Open page</>;
  return (
    <>
      <TopBarCrumb href={`${base}/campaigns`} section="Campaigns" name={c.name} />
      <HeaderActions>
        {/* 768px and up: labelled buttons. Below: round icon buttons with tooltips. */}
        <span className="hidden items-center gap-2 md:flex">
          {url
            ? <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'md')}>{open}</a>
            : <Tooltip label="No link yet" side="bottom"><span className="inline-flex"><Button variant="secondary" disabled>{open}</Button></span></Tooltip>}
          <Button variant="secondary" disabled={!url} onClick={onCopy} leftIcon={<Copy className="h-4 w-4" />}>Copy link</Button>
        </span>
        <span className="flex items-center md:hidden">
          <Tooltip label={url ? 'Open page' : 'No link yet'} side="bottom">
            <span className="inline-flex">
              {url
                ? <IconButton size="md" label="Open page" title={undefined} href={url} target="_blank"><ArrowUpRight /></IconButton>
                : <IconButton size="md" label="Open page" title={undefined} disabled><ArrowUpRight /></IconButton>}
            </span>
          </Tooltip>
          <Tooltip label="Copy link" side="bottom"><span className="inline-flex"><IconButton size="md" label="Copy link" title={undefined} disabled={!url} onClick={onCopy}><Copy /></IconButton></span></Tooltip>
        </span>
        <Menu
          label="More actions"
          trigger={<Button variant="secondary" aria-label="More actions" className="!w-9 !px-0"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></Button>}
          items={[
            ...(onEdit ? [{ key: 'edit', label: 'Edit details', icon: <Pencil />, onSelect: onEdit }] : []),
            { key: 'duplicate', label: 'Duplicate', icon: <CopyPlus />, href: `${base}/campaigns/new?from=${encodeURIComponent(c.id)}` },
          ]}
        />
      </HeaderActions>
    </>
  );
}

/** Status, link and created date, with the Live switch. Turning it off asks first; the switch flips at once and goes back if saving fails. */
function MetaLine({ campaign: c, at }: { campaign: Campaign; at: CampaignRef }) {
  const router = useRouter();
  const [live, setLive] = useState(c.active);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setLive(c.active); }, [c.active]);

  async function save(next: boolean) {
    setLive(next);
    setSaving(true);
    let ok = false;
    try { ok = (await setCampaignLive(at, next)).ok; } catch { /* a network failure: ok stays false */ }
    setSaving(false);
    setAsking(false);
    if (!ok) { setLive(!next); toast('Couldn’t change the campaign. Try again.', 'error'); return; }
    toast(next ? 'Campaign is live' : 'Campaign turned off');
    router.refresh();
  }

  const dot = <span aria-hidden="true" className="text-site-ink/35 max-md:hidden">·</span>; // phones wrap this line, so no dots
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-1 md:flex-nowrap">
      <StatusPill active={live} />
      {dot}
      <Tooltip label={c.shareUrl || 'No link yet'}><span className="min-w-0 max-w-full truncate font-mono text-[13px] text-site-ink/65">{shortLink(at.studioSlug, c.slug)}</span></Tooltip>
      {dot}
      <span className="shrink-0 text-[14px] text-site-ink/65" suppressHydrationWarning>Created {formatDate(c.createdAt)}</span>
      <span className="flex w-full shrink-0 items-center gap-2.5 md:ml-auto md:w-auto md:pl-2">
        <label htmlFor="campaign-live" className="cursor-pointer text-[14px] font-medium text-site-ink2">Live</label>
        <Switch id="campaign-live" checked={live} loading={saving} onChange={(next) => { if (next) void save(true); else setAsking(true); }} />
      </span>
      <PlainConfirm
        open={asking} title="Turn off this campaign?"
        message="People who open the link will see ‘Link not found’ and can’t send their details. You can turn it back on at any time."
        cancelLabel="Keep it live" confirmLabel="Turn off" busy={saving} busyLabel="Turning off…"
        onCancel={() => setAsking(false)} onConfirm={() => void save(false)}
      />
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-site-ink/60">{label}</dt>
      <dd className="min-w-0 text-site-ink2">{children}</dd>
    </>
  );
}

function DetailsCard({ campaign: c, studioSlug, onCopy, onEdit }: { campaign: Campaign; studioSlug: string; onCopy: () => void; onEdit?: () => void }) {
  const description = c.description?.trim();
  return (
    <DetailCard
      title="Details"
      aside={onEdit ? <Button variant="ghost" size="sm" className="-mr-2" leftIcon={<Pencil className="h-4 w-4" />} onClick={onEdit}>Edit details</Button> : undefined}
    >
      <dl className="mt-3 grid grid-cols-[88px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-3 text-[15px] leading-5">
        <Fact label="Link">
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate font-mono text-[14px]">{shortLink(studioSlug, c.slug)}</span>
            {/* The negative margin keeps the 32px button from making this row taller than the others. */}
            <Tooltip label="Copy link"><span className="-my-1.5 inline-flex"><IconButton label="Copy link" title={undefined} disabled={!c.shareUrl} onClick={onCopy}><Copy /></IconButton></span></Tooltip>
          </span>
        </Fact>
        <Fact label="Description">{description ? <span className="block whitespace-pre-line break-words">{description}</span> : <span className="text-site-ink/55">No description</span>}</Fact>
        <Fact label="Created"><span suppressHydrationWarning>{formatDateTime(c.createdAt)}</span></Fact>
        {c.updatedAt && c.updatedAt !== c.createdAt && <Fact label="Last edited"><span suppressHydrationWarning>{formatDateTime(c.updatedAt)}</span></Fact>}
      </dl>
    </DetailCard>
  );
}

export function CampaignDetail({ studioId, studioSlug, campaign: c, leads, canEditDetails }: {
  studioId: string; studioSlug: string; campaign: Campaign;
  /** null: this person has no access to leads. */
  leads: CampaignLeads | null;
  canEditDetails: boolean;
}) {
  const { copyLink, copyDialog } = useCopyLink();
  const [editing, setEditing] = useState(false);
  const base = `/admin/studios/${studioId}`;
  const leadsHref = `${base}/leads?campaignId=${encodeURIComponent(c.id)}`;
  const at: CampaignRef = { studioId, campaignId: c.id, studioSlug, campaignSlug: c.slug };
  const copy = () => void copyLink(c.shareUrl);
  const edit = canEditDetails ? () => setEditing(true) : undefined;
  const plans = c.fitnessPlans ?? [];

  return (
    <div className="space-y-4 pb-6 pt-1">
      <TopBarControls campaign={c} base={base} onCopy={copy} onEdit={edit} />
      <MetaLine campaign={c} at={at} />
      {leads
        ? <StageCard leads={leads} leadsHref={leadsHref} canCopy={!!c.shareUrl} onCopy={copy} />
        : (
          <div className="rounded-2xl border border-[var(--border-default)] bg-white px-5 py-4 text-[15px] text-site-ink/70 shadow-card">
            You don’t have access to leads, so this campaign’s leads are hidden.
          </div>
        )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[1100px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <PlansCard key={JSON.stringify(plans)} at={at} initial={plans} />
        <DetailsCard campaign={c} studioSlug={studioSlug} onCopy={copy} onEdit={edit} />
      </div>
      {leads && <RecentLeads studioId={studioId} leads={leads.recent} total={leads.total} leadsHref={leadsHref} />}
      {canEditDetails && <EditDetailsSheet open={editing} onClose={() => setEditing(false)} at={at} campaign={c} />}
      {copyDialog}
    </div>
  );
}
