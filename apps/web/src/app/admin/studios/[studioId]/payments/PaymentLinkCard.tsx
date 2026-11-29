'use client';

import { useEffect, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Combobox, type ComboItem } from '@/components/ui/Combobox';
import { Field } from '@/components/ui/Field';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { Campaign } from '@/lib/types';
import { PANEL } from './gridLayout';
import { campaignOrigin, paymentLink } from './logic';

export type CampaignsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; campaigns: Campaign[] };
type LeadHit = { id: string; name: string; phone: string };

const MIN_CHARS = 2;

/**
 * "Payment link for a lead": pick a campaign (only when there are several) and a lead (server search by name or phone),
 * and the link shows once a lead is picked. Hidden when the business has no campaign.
 */
export function PaymentLinkCard({ studioId, studioSlug, state, onRetry }: { studioId: string; studioSlug?: string; state: CampaignsState; onRetry: () => void }) {
  // Active campaigns first; an inactive one says so.
  const campaigns = useMemo(() => (state.status === 'ready' ? [...state.campaigns].sort((a, b) => Number(b.active) - Number(a.active)) : []), [state]);
  const [slug, setSlug] = useState('');
  const campaign = campaigns.find((c) => c.slug === slug) ?? campaigns[0];

  const [lead, setLead] = useState<LeadHit | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<LeadHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [answered, setAnswered] = useState<{ term: string; failed: boolean } | null>(null);

  // Server search, 300ms after typing stops, from 2 characters; an older answer never replaces a newer one.
  const term = query.trim();
  useEffect(() => {
    if (term.length < MIN_CHARS) { setHits([]); setSearching(false); setAnswered(null); return; }
    setSearching(true);
    let live = true;
    const t = setTimeout(() => {
      api<{ leads?: LeadHit[] | null }>(`/api/v1/studios/${studioId}/leads?search=${encodeURIComponent(term)}&limit=8`)
        .then((r) => { if (live) { setHits(r.leads ?? []); setAnswered({ term, failed: false }); } })
        .catch(() => { if (live) { setHits([]); setAnswered({ term, failed: true }); } })
        .finally(() => { if (live) setSearching(false); });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [term, studioId]);

  if (state.status === 'ready' && campaigns.length === 0) return null;

  const items: ComboItem[] = [...hits, ...(lead && !hits.some((h) => h.id === lead.id) ? [lead] : [])]
    .map((l) => ({ id: l.id, label: l.name || 'Unnamed lead', hint: l.phone || undefined }));
  const emptyText = term.length < MIN_CHARS ? 'Type 2 or more characters'
    : searching || answered?.term !== term ? 'Searching…'
    : answered.failed ? 'Couldn’t search. Try again.' : 'No matching leads';

  const url = campaign ? paymentLink(campaign.shareUrl, campaign.studioSlug || studioSlug, lead?.id) : null;
  const validCampaign = !!campaign && !!campaignOrigin(campaign.shareUrl) && !!(campaign.studioSlug || studioSlug);

  async function copy() {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast('Couldn’t copy. Select the link and copy it by hand.', 'error'); }
  }

  return (
    <section className={PANEL} aria-label="Payment link for a lead">
      <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.015em] text-site-ink2">Payment link for a lead</h2>
      <p className="mt-1.5 text-[14px] leading-5 text-site-ink/60">The assistant adds this link by itself when it sends it. To send it yourself, pick the lead first.</p>

      {state.status === 'loading' && <div className="mt-4 animate-pulse space-y-3" aria-busy="true"><div className="h-9 rounded-[12px] bg-site-ink/[.06]" /><div className="h-9 rounded-[12px] bg-site-ink/[.06]" /></div>}
      {state.status === 'error' && (
        <div className="mt-4 rounded-[14px] border border-dashed border-site-ink/20 px-4 py-6 text-center">
          <p className="text-[15px] font-medium text-site-ink2">Couldn’t load the campaigns</p>
          <Button variant="glass" onClick={onRetry} className="mt-3">Try again</Button>
        </div>
      )}
      {state.status === 'ready' && campaign && (
        <div className="mt-4 space-y-4">
          {campaigns.length > 1 && (
            <Field label="Campaign">
              {(id) => (
                <Select id={id} fieldSize="dense" className="text-[15px]" value={campaign.slug} onChange={(e) => setSlug(e.target.value)}>
                  {campaigns.map((c) => <option key={c.id} value={c.slug}>{c.name}{c.active ? '' : ' (inactive)'}</option>)}
                </Select>
              )}
            </Field>
          )}
          <Field label="Lead">
            {(id) => (
              <Combobox
                id={id} size="toolbar" className="h-9 w-full text-[15px]" label="Lead" items={items} value={lead?.id ?? null}
                placeholder="Search by name or phone" searchPlaceholder="Search by name or phone" emptyText={emptyText}
                onQueryChange={setQuery} onChange={(leadId) => setLead([...hits, ...(lead ? [lead] : [])].find((l) => l.id === leadId) ?? null)}
              />
            )}
          </Field>

          {!validCampaign ? (
            <p className="rounded-[12px] bg-site-paper px-3.5 py-3 text-[14px] text-site-ink/70">This campaign has no valid link</p>
          ) : (
            <div>
              {url
                ? <code className="block select-all break-all rounded-[10px] border border-[var(--border-default)] bg-site-paper px-3 py-2 font-mono text-[13px] leading-[18px] text-site-ink2">{url}</code>
                : <p className="rounded-[10px] border border-[var(--border-default)] bg-site-paper px-3 py-2 text-[14px] leading-[18px] text-site-ink/50">Pick a lead to get their link</p>}
              <Button variant="glass" disabled={!url} onClick={() => void copy()} leftIcon={<Copy className="h-4 w-4" />} className="mt-3 w-full">Copy link</Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
