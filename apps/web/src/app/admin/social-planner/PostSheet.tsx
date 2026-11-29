'use client';

// "New post" / "Edit post": a right-hand sheet for writing a post for a CHOSEN business. Every write goes to that business's
// own id (the post's `studioId` when editing, the business picked here when creating); nothing uses a hardcoded id.

import { Trash2 } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clearDraft, onSessionExpiring, saveDraft } from '@/lib/sessionGuard';
import { AiCopyPopover } from './AiCopyPopover';
import { DateTimeField, nextSlot } from './DateTimeField';
import { MediaField } from './MediaField';
import { PlatformPicker } from './PlatformPicker';
import { PreviewSection } from './PostPreview';
import { NO_CAMPAIGN, PLATFORMS, UNKNOWN, connectHref, connectedFrom, dayName, type Connected, type PlatformName, type Post, type PostDraft } from './data';
import { nextWholeHour, wallParts, zonedToInstant } from './zone';

// saveDraft() adds the `studiox:draft:` prefix itself, so the stored key is `studiox:draft:social-post:global` (what the old planner used);
// a business's own planner keeps its draft under its own id, `studiox:draft:social-post:{studioId}`, as the old business planner did.
export const DRAFT_KEY = 'social-post:global';
export const draftKeyFor = (businessId?: string) => (businessId ? `social-post:${businessId}` : DRAFT_KEY);
export type { PostDraft };
export type Load = 'idle' | 'loading' | 'ready' | 'error';

/** A business's own planner: the sheet is for this business only (no picker), in its time zone, with its channel connections. */
export interface SheetScope {
  id: string; name: string; logoUrl?: string; timeZone?: string;
  connected: Connected | null; channelStatus: Load; onRetryChannels: () => void;
}

export type SheetMode =
  | { kind: 'new'; businessId?: string }
  | { kind: 'edit'; post: Post }
  | { kind: 'duplicate'; post: Post }
  | { kind: 'restore'; draft: PostDraft };

/** The platforms' own limits on post length. */
const LIMIT: Record<PlatformName, number> = { Instagram: 2200, 'X (Twitter)': 280, Facebook: 5000, 'Google Ads': 5000 };
const limitOf = (p: PlatformName | '') => (p ? LIMIT[p] : 5000);
const fmt = (n: number) => n.toLocaleString('en-US');

interface Campaign { id: string; name: string; slug: string; shareUrl: string; active?: boolean }
type Form = Omit<PostDraft, 'editingId'>;

/** A stored time as the date + time on the clock in `tz` (the admin's own when none). A draft's date is only a placeholder, so it is kept only while it is still ahead. */
function localParts(iso: string, keepPast: boolean, tz?: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || (!keepPast && d.getTime() <= Date.now())) return { date: '', time: '' };
  return wallParts(d, tz);
}

function initialForm(mode: SheetMode, businessCount: number, only: string, scope?: SheetScope): Form & { editingId: string | null } {
  const tz = scope?.timeZone;
  if (mode.kind === 'edit' || mode.kind === 'duplicate') {
    const p = mode.post;
    const when = mode.kind === 'edit' ? localParts(p.scheduledAt, p.status !== 'draft', tz) : { date: '', time: '' };
    return { businessId: scope?.id ?? p.studioId, campaign: p.campaign, platform: p.platform, copy: p.copy, mediaUrl: p.mediaUrl ?? '', mediaName: '', ...when, editingId: mode.kind === 'edit' ? p.id : null };
  }
  if (mode.kind === 'restore') return { ...mode.draft, businessId: scope?.id ?? mode.draft.businessId };
  const slot = scope ? nextWholeHour(new Date(), tz) : nextSlot();
  return { businessId: scope?.id ?? mode.businessId ?? (businessCount === 1 ? only : ''), campaign: '', platform: '' as PlatformName, copy: '', mediaUrl: '', mediaName: '', ...slot, editingId: null };
}

export function PostSheet({ mode, businesses, names, scope, onClose, onSaved }: {
  mode: SheetMode; businesses: { id: string; name: string }[]; names?: Record<string, string>; scope?: SheetScope; onClose: () => void; onSaved: () => void;
}) {
  const uid = useId();
  const tz = scope?.timeZone;
  const draftKey = draftKeyFor(scope?.id);
  const init = useMemo(() => initialForm(mode, businesses.length, businesses[0]?.id ?? '', scope), []); // eslint-disable-line react-hooks/exhaustive-deps -- the sheet is mounted fresh per open
  const [f, setF] = useState<Form & { editingId: string | null }>(init);
  const baseline = useRef(init); // what "no changes" means: the form as opened, plus the default platform once it is picked
  const [campaigns, setCampaigns] = useState<{ list: Campaign[]; status: Load }>({ list: [], status: 'idle' });
  const [channels, setChannels] = useState<{ connected: Connected | null; status: Load }>({ connected: null, status: 'idle' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const skipDiscard = useRef(false);
  const loadId = useRef(0);

  const readOnlyBusiness = !!scope || mode.kind === 'edit' || mode.kind === 'duplicate' || f.editingId !== null;
  const keepPlatform = mode.kind === 'new' ? undefined : (mode.kind === 'restore' ? mode.draft.platform : mode.post.platform);
  const businessName = scope?.name || names?.[f.businessId] || businesses.find((b) => b.id === f.businessId)?.name || UNKNOWN;
  const patch = (p: Partial<Form>) => { setF((s) => ({ ...s, ...p })); setFormError(null); };
  const isEdit = f.editingId !== null;

  // This business's campaigns and real channel connections (the same sources the business Social planner uses). In a business's own
  // planner the page already knows the connections (its Accounts strip), so only the campaigns load here.
  const load = useCallback(async (id: string) => {
    if (!id) { setCampaigns({ list: [], status: 'idle' }); setChannels({ connected: null, status: 'idle' }); return; }
    const mine = ++loadId.current;
    setCampaigns((s) => ({ ...s, status: 'loading' }));
    if (!scope) setChannels((s) => ({ ...s, status: 'loading' }));
    const [camp, chan] = await Promise.allSettled([
      api<{ campaigns?: Campaign[] }>(`/api/v1/studios/${id}/campaigns`),
      scope ? Promise.resolve(null) : Promise.all([
        api<{ metaAppId?: string; hasMetaAppSecret?: boolean }>(`/api/v1/admin/studios/${id}`),
        api<{ channels?: { kind: string; status?: string }[] }>(`/api/v1/studios/${id}/messaging/channels`),
      ]),
    ]);
    if (mine !== loadId.current) return; // the business changed while we waited
    setCampaigns(camp.status === 'fulfilled' ? { list: Array.isArray(camp.value.campaigns) ? camp.value.campaigns : [], status: 'ready' } : { list: [], status: 'error' });
    if (scope) return;
    if (chan.status === 'fulfilled' && chan.value) {
      const [studio, ch] = chan.value;
      setChannels({ connected: connectedFrom(!!(studio.metaAppId && studio.hasMetaAppSecret), ch.channels ?? []), status: 'ready' });
    } else setChannels({ connected: null, status: 'error' });
  }, [scope?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- the scope's id is all `load` reads from it
  useEffect(() => { void load(f.businessId); }, [f.businessId, load]);

  // New post: default to the first platform this business has connected.
  const conn = scope ? { connected: scope.connected, status: scope.channelStatus } : channels;
  useEffect(() => {
    if (conn.status !== 'ready' || f.platform) return;
    const first = PLATFORMS.find((p) => conn.connected?.[p]);
    if (first) { baseline.current = { ...baseline.current, platform: first }; setF((s) => ({ ...s, platform: first })); } // a default isn't a change the person made
  }, [conn.status, conn.connected, f.platform]);

  // A draft left by an expired session: it is ours now, so clear it and say so.
  const restored = useRef(false);
  useEffect(() => {
    if (mode.kind !== 'restore' || restored.current) return;
    restored.current = true;
    clearDraft(draftKey);
    toast('Restored your unsaved draft.');
  }, [mode]);

  // If the session dies while there is copy in the box, keep it (lib/sessionGuard.ts).
  const latest = useRef(f);
  latest.current = f;
  useEffect(() => onSessionExpiring(() => { const s = latest.current; if (s.copy.trim()) saveDraft<PostDraft>(draftKey, s); }), [draftKey]);

  const dirty = JSON.stringify(f) !== JSON.stringify(baseline.current);
  const requestClose = async () => {
    if (!skipDiscard.current && dirty && !saving) {
      const ok = await confirmDialog({ title: 'Discard this post?', message: 'Your changes won’t be saved.', confirmLabel: 'Discard', destructive: true });
      if (!ok) return;
    }
    onClose();
  };

  // The names to pick from. In a business's planner, campaigns that are switched off sit under an "Inactive" label.
  const { plainCampaigns, inactiveCampaigns } = useMemo(() => {
    const inactive = scope ? campaigns.list.filter((c) => c.active === false).map((c) => c.name) : [];
    const plain = campaigns.list.map((c) => c.name).filter((n) => !inactive.includes(n));
    return { plainCampaigns: f.campaign && !plain.includes(f.campaign) && !inactive.includes(f.campaign) ? [...plain, f.campaign] : plain, inactiveCampaigns: inactive }; // an old post's campaign stays selectable
  }, [campaigns.list, f.campaign, scope]);
  const shareUrlFor = (name: string) => campaigns.list.find((c) => c.name === name)?.shareUrl ?? (mode.kind === 'edit' || mode.kind === 'duplicate' ? (mode.post.campaign === name ? mode.post.campaignShareUrl : '') : '') ?? '';

  const limit = limitOf(f.platform);
  const over = f.copy.length > limit;

  async function save(status: 'scheduled' | 'draft') {
    const e: Record<string, string> = {};
    if (!f.businessId) e.business = 'Pick a business.';
    if (!f.platform) e.platform = 'Pick a platform.';
    if (over) e.copy = `Keep it to ${fmt(limit)} characters.`;
    let scheduledAt = new Date().toISOString(); // a draft with no date keeps "now" as its placeholder
    const when = f.date && f.time ? zonedToInstant(f.date, f.time, tz) : null;
    if (status === 'scheduled') {
      if (!f.copy.trim()) e.copy = 'Write the post before scheduling it.';
      if (!when || Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) e.when = 'Pick a time in the future.';
    }
    if (when && !Number.isNaN(when.getTime())) scheduledAt = when.toISOString();
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    setFormError(null);
    const json = {
      campaign: f.campaign || NO_CAMPAIGN, campaignShareUrl: f.campaign ? shareUrlFor(f.campaign) : '',
      platform: f.platform, copy: f.copy, mediaUrl: f.mediaUrl, status, scheduledAt,
    };
    try {
      if (f.editingId) await api(`/api/v1/studios/${f.businessId}/social-posts/${f.editingId}`, { method: 'PUT', json });
      else await api(`/api/v1/studios/${f.businessId}/social-posts`, { method: 'POST', json });
      toast(status === 'draft' ? 'Draft saved' : f.editingId ? 'Post updated' : `Post scheduled for ${dayName(when!, new Date(), tz)}, ${f.time}`);
      clearDraft(draftKey);
      skipDiscard.current = true;
      onSaved();
      onClose();
    } catch {
      setFormError('Couldn’t save the post. Try again.');
      toast('Couldn’t save the post. Try again.', 'error');
      setSaving(false);
    }
  }

  // Editing a post in a business's planner: delete it from here, which closes the sheet.
  async function remove() {
    if (!f.editingId) return;
    const ok = await confirmDialog({ title: 'Delete this post?', message: 'It will be removed from the queue.', confirmLabel: 'Delete', destructive: true, icon: Trash2 });
    if (!ok) return;
    setSaving(true);
    setFormError(null);
    try {
      await api(`/api/v1/studios/${f.businessId}/social-posts/${f.editingId}`, { method: 'DELETE' });
      toast('Post deleted');
      clearDraft(draftKey);
      skipDiscard.current = true;
      onSaved();
      onClose();
    } catch {
      setFormError('Couldn’t delete the post. Try again.');
      toast('Couldn’t delete the post. Try again.', 'error');
      setSaving(false);
    }
  }

  const busy = saving || uploading;
  const L = 'mb-1.5 block text-[14px] font-medium text-slate-700';
  const businessItems = businesses.map((b) => ({ id: b.id, label: b.name }));

  return (
    <Sheet
      open onClose={requestClose} fullBelow="sm" title={isEdit ? 'Edit post' : 'New post'}
      footer={<>
        {scope && isEdit && <Button size="lg" variant="ghost" className="mr-auto text-red-600 hover:text-red-700" disabled={busy} leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => void remove()}>Delete post</Button>}
        <Button size="lg" variant="outline" disabled={busy} onClick={() => save('draft')}>Save draft</Button>
        <Button size="lg" loading={saving} disabled={busy || over} onClick={() => save('scheduled')}>{isEdit && mode.kind === 'edit' && mode.post.status !== 'draft' ? 'Update post' : 'Schedule post'}</Button>
      </>}
    >
      <div className="space-y-5">
        {/* Business */}
        <div>
          <label htmlFor={`${uid}-biz`} className={L}>Business</label>
          {readOnlyBusiness ? (
            <div id={`${uid}-biz`} className="flex h-11 items-center gap-3 rounded-[12px] border border-[var(--border-default)] bg-site-ink/[.03] px-2.5 text-[15px] text-site-ink2">
              <InitialsTile name={businessName} className="h-7 w-7 rounded-[8px] text-[12px]" />
              <span className="truncate font-medium">{businessName}</span>
            </div>
          ) : (
            <Combobox
              id={`${uid}-biz`} label="Business" items={businessItems} value={f.businessId} className="h-11" placeholder="Choose a business" searchPlaceholder="Search businesses"
              onChange={(id) => { if (id !== f.businessId) { setErrors((x) => ({ ...x, business: '' })); setF((s) => ({ ...s, businessId: id, campaign: '', platform: '' as PlatformName })); } }}
            />
          )}
          {errors.business && <p role="alert" className="mt-1.5 text-[14px] text-red-600">{errors.business}</p>}
        </div>

        {/* Campaign */}
        <div>
          <label htmlFor={`${uid}-camp`} className={L}>Campaign</label>
          <Select id={`${uid}-camp`} fieldSize="lg" className="text-[15px]" value={f.campaign} disabled={!f.businessId || campaigns.status === 'loading'} onChange={(e) => patch({ campaign: e.target.value })}>
            <option value="">None</option>
            {plainCampaigns.map((n) => <option key={n} value={n}>{n}</option>)}
            {inactiveCampaigns.length > 0 && <optgroup label="Inactive">{inactiveCampaigns.map((n) => <option key={n} value={n}>{n}</option>)}</optgroup>}
          </Select>
          {campaigns.status === 'error' && (
            <p role="alert" className="mt-1.5 text-[14px] text-red-600">
              Couldn’t load this business’s campaigns.{' '}
              <button type="button" onClick={() => void load(f.businessId)} className="rounded underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">Try again</button>
            </p>
          )}
        </div>

        {/* Platform */}
        <div>
          <PlatformPicker
            labelId={`${uid}-plat`} businessId={f.businessId} value={f.platform} onChange={(p) => { patch({ platform: p }); setErrors((x) => ({ ...x, platform: '' })); }}
            connected={conn.connected} status={conn.status} keep={keepPlatform}
            onRetry={() => (scope ? scope.onRetryChannels() : void load(f.businessId))} connectHref={scope ? (p) => connectHref(scope.id, p) : undefined}
          />
          {errors.platform && <p role="alert" className="mt-1.5 text-[14px] text-red-600">{errors.platform}</p>}
        </div>

        {/* Copy */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <label htmlFor={`${uid}-copy`} className="text-[14px] font-medium text-slate-700">Copy</label>
            <AiCopyPopover businessId={f.businessId} businessName={businessName} campaign={f.campaign} platform={f.platform} onResult={(text) => { patch({ copy: text }); setErrors((x) => ({ ...x, copy: '' })); }} />
          </div>
          <Textarea id={`${uid}-copy`} rows={6} className="text-[15px]" invalid={over || !!errors.copy} value={f.copy} placeholder="Write the post, or use Write with AI" onChange={(e) => { patch({ copy: e.target.value }); setErrors((x) => ({ ...x, copy: '' })); }} aria-describedby={`${uid}-count`} />
          <div className="mt-1.5 flex items-start justify-between gap-3">
            {errors.copy ? <p role="alert" className="text-[14px] text-red-600">{errors.copy}</p> : <span />}
            <span id={`${uid}-count`} className={cn('shrink-0 text-[13px] tabular-nums', over ? 'font-medium text-red-600' : 'text-site-ink/55')}>{fmt(f.copy.length)} / {fmt(limit)}</span>
          </div>
        </div>

        {/* Media */}
        <MediaField labelId={`${uid}-media`} businessId={f.businessId} url={f.mediaUrl} name={f.mediaName} live={!!scope} onChange={(url, name) => patch({ mediaUrl: url, mediaName: name })} onBusy={setUploading} />

        {/* When */}
        <DateTimeField labelId={`${uid}-when`} date={f.date} time={f.time} error={errors.when} timeZone={tz} onChange={(v) => { patch(v); setErrors((x) => ({ ...x, when: '' })); }} />

        {/* Preview (a business's planner): how the post will look, with this business's own logo and name. */}
        {scope && <PreviewSection platform={f.platform} name={scope.name} logoUrl={scope.logoUrl} copy={f.copy} mediaUrl={f.mediaUrl} />}

        {formError && <p role="alert" className="text-[14px] font-medium text-red-600">{formError}</p>}
      </div>
    </Sheet>
  );
}
