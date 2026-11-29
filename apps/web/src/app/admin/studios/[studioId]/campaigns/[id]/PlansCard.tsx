'use client';

// "Plans or services": New campaign's chip input over the saved plans, with Undo and Save.
// The parent keys this card on the saved plans, so a re-read with different plans starts it afresh.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { PlanChips } from '../new/PlanChips';
import { addPlans } from '../new/data';
import { samePlans } from './data';
import { DetailCard } from './parts';
import { updateCampaignFitnessPlans, type CampaignRef } from './plans-actions';

export function PlansCard({ at, initial, className }: { at: CampaignRef; initial: string[]; className?: string }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [plans, setPlans] = useState(initial);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const dirty = !samePlans(plans, saved) || pending.trim() !== '';

  function undo() { setPlans(saved); setPending(''); setError(''); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const next = pending.trim() ? addPlans(plans, pending).plans : plans;
    setPlans(next); setPending(''); setError('');
    if (samePlans(next, saved)) return;
    setSaving(true);
    try {
      const res = await updateCampaignFitnessPlans({ ...at, fitnessPlans: next });
      if (res.ok) { setSaved(next); toast('Plans saved'); router.refresh(); }
      else if (res.details?.fitnessPlans) setError(res.details.fitnessPlans);
      else toast('Couldn’t save the plans. Try again.', 'error');
    } catch {
      toast('Couldn’t save the plans. Try again.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <DetailCard title="Plans or services" className={className}>
      {/* noValidate + a submit button only: Enter inside the chip input adds a chip and never saves. */}
      <form onSubmit={save} noValidate className="mt-3 flex flex-1 flex-col">
        <label htmlFor="plans" className="sr-only">Plans or services</label>
        {/* A disabled fieldset blocks the input and every ✕ while saving. */}
        <fieldset disabled={saving} className={cn('min-w-0', saving && 'opacity-60')}>
          <PlanChips id="plans" plans={plans} onChange={(p) => { setPlans(p); setError(''); }} pending={pending} onPending={setPending} invalid={!!error} describedBy={error ? 'plans-error' : 'plans-hint'} />
        </fieldset>
        {error
          ? <p id="plans-error" role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">{error}</p>
          : <p id="plans-hint" className="mt-1.5 text-[13px] leading-4 text-site-ink/55">Customers pick one on your form. The first one is the default for leads you add yourself.</p>}
        <div className="mt-auto flex justify-end gap-2 pt-4">
          {dirty && <Button variant="ghost" disabled={saving} onClick={undo}>Undo changes</Button>}
          <Button type="submit" loading={saving} disabled={!dirty}>{saving ? 'Saving…' : 'Save changes'}</Button>
        </div>
      </form>
    </DetailCard>
  );
}
