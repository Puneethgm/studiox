'use client';

// Settings → Offers: the prices and offers the assistant may quote to customers, as a table. "Add offer" and "Edit" open a
// sheet; the switch in a row turns an offer on or off at once; the row menu deletes it. Reads come from the server page, every
// write is a Server Action (./actions), and the table keeps its own copy so rows change without a reload.

import { Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Switch } from '@/components/ui/Switch';
import { toast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { redirectToLoginFromHere } from '@/lib/sessionGuard';
import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { formatPrice } from '../plans/format';
import { deleteOffer, updateOffer, type Offer, type OfferInput, type OfferResult } from './actions';
import { OfferSheet } from './OfferSheet';

// Same columns in the header and every row. Below 1024px a row is a small stack: name, switch and menu, then price and terms.
const COLS = 'lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,2fr)_72px_40px]';

export function OffersClient({ studioId, currency, initial }: { studioId: string; currency: string; initial: Offer[] }) {
  const router = useRouter();
  const [offers, setOffers] = useState(initial);
  const [sheet, setSheet] = useState<{ offer: Offer | null } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Show a failed action above the table (and as a toast); a dead session goes to sign-in instead. */
  function failed(res: Extract<OfferResult, { ok: false }>, fallback: string) {
    if (res.code === 'unauthorized') { redirectToLoginFromHere(); return; }
    const message = res.error && !/^HTTP \d+$/.test(res.error) ? res.error : fallback;
    setError(message);
    toast(message, 'error');
  }

  async function toggle(offer: Offer) {
    const next = !offer.isActive;
    const set = (isActive: boolean) => setOffers((os) => os.map((o) => (o.id === offer.id ? { ...o, isActive } : o)));
    setBusyId(offer.id);
    setError(null);
    set(next); // the switch moves at once; it goes back if the save fails
    const res = await updateOffer(studioId, offer.id, { name: offer.name, description: offer.description, terms: offer.terms, priceSgd: offer.priceSgd, isActive: next });
    setBusyId(null);
    if (!res.ok) { set(offer.isActive); return failed(res, `Couldn’t turn ${offer.name} ${next ? 'on' : 'off'}. Try again.`); }
    toast(`Offer turned ${next ? 'on' : 'off'}`);
  }

  async function remove(offer: Offer) {
    const ok = await confirmDialog({
      title: `Delete ${offer.name}?`,
      message: 'Your assistant will stop quoting it.',
      confirmLabel: 'Delete offer', tone: 'danger', destructive: true,
    });
    if (!ok) return;
    setBusyId(offer.id);
    setError(null);
    const res = await deleteOffer(studioId, offer.id);
    setBusyId(null);
    if (!res.ok) return failed(res, `Couldn’t delete ${offer.name}. Try again.`);
    setOffers((os) => os.filter((o) => o.id !== offer.id));
    toast('Offer deleted');
  }

  function saved(offer: Offer | null, input: OfferInput) {
    const editing = sheet?.offer;
    if (editing) setOffers((os) => os.map((o) => (o.id === editing.id ? { ...o, ...input, ...(offer ?? {}) } : o)));
    else if (offer) setOffers((os) => [offer, ...os]); // newest first
    else router.refresh(); // created, but the API didn't send the offer back: reload the list
    setError(null);
  }

  const add = () => setSheet({ offer: null });

  return (
    <>
      <SectionHeader
        title="Offers"
        right={<Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={add}>Add offer</Button>}
      >
        Prices and offers your assistant is allowed to quote to customers.
      </SectionHeader>

      <Card noPadding>
        {error && <p role="alert" className="border-b border-[var(--border-default)] px-4 py-3 text-[14px] font-medium text-red-600 dark:text-red-400">{error}</p>}
        {offers.length === 0 ? (
          <EmptyState
            icon={<Tag />}
            title="No offers yet"
            description="Add one so your assistant can quote it."
            action={<Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={add}>Add offer</Button>}
          />
        ) : (
          <div role="table" aria-label="Offers" aria-rowcount={offers.length + 1}>
            <div role="row" className={cn('hidden gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-[var(--text-secondary)] lg:grid', COLS)}>
              <span role="columnheader">Offer</span>
              <span role="columnheader">Price</span>
              <span role="columnheader">Terms</span>
              <span role="columnheader">Active</span>
              <span role="columnheader" className="sr-only">Actions</span>
            </div>
            <div role="rowgroup">
              {offers.map((o) => {
                const busy = busyId === o.id;
                const items: MenuItem[] = [
                  { key: 'edit', label: 'Edit', icon: <Pencil />, disabled: busy, onSelect: () => setSheet({ offer: o }) },
                  { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', disabled: busy, onSelect: () => void remove(o) },
                ];
                return (
                  <div
                    key={o.id} role="row"
                    className={cn('grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--border-default)] px-4 py-3 text-[15px] last:border-b-0 lg:min-h-[56px] lg:gap-x-4 lg:py-2', COLS)}
                  >
                    <div role="cell" className="order-1 min-w-0 lg:order-none">
                      <span className="block truncate text-[15px] font-medium text-[var(--text-primary)]">{o.name}</span>
                      {o.description && <span className="block truncate text-[14px] text-[var(--text-secondary)]">{o.description}</span>}
                    </div>
                    <div role="cell" className="order-4 col-span-3 tabular-nums text-[var(--text-primary)] lg:order-none lg:col-span-1">
                      {o.priceSgd === 0 ? 'Free' : formatPrice(o.priceSgd, currency)}
                    </div>
                    <div role="cell" className={cn('order-5 col-span-3 min-w-0 text-[var(--text-secondary)] lg:order-none lg:col-span-1', !o.terms && 'hidden lg:block')}>
                      {o.terms ? <Tooltip label={o.terms}><span className="block truncate">{o.terms}</span></Tooltip> : '—'}
                    </div>
                    <div role="cell" className="order-2 lg:order-none">
                      <Switch checked={o.isActive} onChange={() => void toggle(o)} label={`${o.name} is active`} loading={busy} />
                    </div>
                    <div role="cell" className="order-3 flex justify-end lg:order-none">
                      <Menu label={`Actions for ${o.name}`} items={items} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {sheet && <OfferSheet studioId={studioId} currency={currency} offer={sheet.offer} onClose={() => setSheet(null)} onSaved={saved} />}
    </>
  );
}
