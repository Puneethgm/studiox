'use client';

// Adding one lead by hand (a walk-in or a phone enquiry), in a side sheet. The Pipeline and the Leads page share it.
// Name and Phone are required; a server field error lands under its field.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/toast';
import type { Campaign, Lead } from '@/lib/types';
import { createLeadAction } from './actions';
import { leadFormErrors, type LeadFormValues } from './addLead';

const EMPTY: LeadFormValues = { name: '', phone: '', email: '', plan: '' };
const FORM_ID = 'add-lead-form';

export function AddLeadSheet({ open, onClose, studioId, campaigns, campaignsForbidden, onAdded }: {
  open: boolean; onClose: () => void; studioId: string; campaigns: Campaign[];
  /** The person can't see campaigns (a 403), which is not the same as there being none. */
  campaignsForbidden?: boolean;
  /** The new lead as the form knows it, so a board can show its card before the list is re-read. */
  onAdded?: (lead: Lead) => void;
}) {
  const router = useRouter();
  const active = campaigns.filter((c) => c.active !== false);
  const [values, setValues] = useState<LeadFormValues>(EMPTY);
  const [campaignId, setCampaignId] = useState('');
  const [greet, setGreet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState<Partial<Record<keyof LeadFormValues, boolean>>>({});
  const [server, setServer] = useState<Record<string, string>>({});

  // Each time it opens: an empty form with the first active campaign chosen.
  useEffect(() => {
    if (!open) return;
    setValues(EMPTY); setGreet(false); setSaving(false); setTried(false); setLeft({}); setServer({});
    setCampaignId(active[0]?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens; a background refresh must not reset a half-filled form
  }, [open]);

  const found = leadFormErrors(values);
  // A problem shows once its field was left, or after a try; what the server says about a field wins.
  const errorFor = (k: keyof LeadFormValues) => server[k === 'plan' ? 'fitnessPlan' : k] ?? (tried || left[k] ? found[k] : undefined);
  const set = (k: keyof LeadFormValues) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    setServer((s) => { const { [k === 'plan' ? 'fitnessPlan' : k]: _gone, ...rest } = s; void _gone; return rest; });
  };
  const blur = (k: keyof LeadFormValues) => () => setLeft((l) => ({ ...l, [k]: true }));

  const dirty = greet || Object.values(values).some((v) => v.trim() !== '');
  async function close() {
    if (saving) return;
    if (dirty && !(await confirmDialog({ title: 'Discard this lead?', message: 'What you’ve typed won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    setServer({});
    const name = values.name.trim(), phone = values.phone.trim(), email = values.email.trim(), plan = values.plan.trim();
    try {
      const res = await createLeadAction(studioId, { campaignId: campaignId || undefined, name, phone, email: email || undefined, fitnessPlan: plan || undefined, sendGreeting: greet });
      if (!res.ok) {
        setServer(res.details ?? { _: res.error });
        if (!res.details) toast(res.error || 'Couldn’t add the lead.', 'error');
        return;
      }
      const campaign = active.find((c) => c.id === campaignId);
      const now = new Date().toISOString();
      onAdded?.({
        id: res.id, studioId, name, phone, email, status: 'new', source: 'manual', campaignId: campaign?.id ?? '', campaignName: campaign?.name,
        fitnessPlan: plan || campaign?.fitnessPlans?.[0] || '', createdAt: now, updatedAt: now, tags: [], notes: '', contactAttempts: 0,
      } as unknown as Lead);
      toast('Lead added');
      router.refresh();
      onClose();
    } catch {
      setServer({ _: 'Couldn’t add the lead. Try again.' });
    } finally {
      setSaving(false);
    }
  }

  const input = 'text-[14px]';
  return (
    <Sheet
      open={open} onClose={() => void close()} title="Add lead" fullBelow="sm"
      footer={<>
        <Button variant="secondary" disabled={saving} onClick={() => void close()}>Cancel</Button>
        <Button type="submit" form={FORM_ID} disabled={saving || !values.name.trim() || !values.phone.trim()}>{saving ? 'Adding…' : 'Add lead'}</Button>
      </>}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="space-y-4">
        <Field label="Name" error={errorFor('name')}>
          {(id, d) => <Input id={id} aria-describedby={d} required className={input} value={values.name} onChange={set('name')} onBlur={blur('name')} placeholder="Jane Doe" autoComplete="off" invalid={!!errorFor('name')} />}
        </Field>
        <Field label="Phone" error={errorFor('phone')}>
          {(id, d) => <Input id={id} aria-describedby={d} type="tel" required className={input} value={values.phone} onChange={set('phone')} onBlur={blur('phone')} placeholder="+65 9123 4567" autoComplete="off" invalid={!!errorFor('phone')} />}
        </Field>
        <Field label="Email" optional error={errorFor('email')}>
          {(id, d) => <Input id={id} aria-describedby={d} type="email" className={input} value={values.email} onChange={set('email')} onBlur={blur('email')} placeholder="jane@example.com" autoComplete="off" invalid={!!errorFor('email')} />}
        </Field>
        {campaignsForbidden ? (
          <p className="text-[13px] leading-5 text-site-ink/60">You don’t have access to campaigns, so this lead won’t be linked to one.</p>
        ) : active.length === 0 ? (
          <p className="text-[13px] leading-5 text-site-ink/60">
            No active campaigns. Leads you add won’t be linked to one.{' '}
            <Link href={`/admin/studios/${studioId}/campaigns`} className="font-medium text-site-ink2 underline underline-offset-4">Go to Campaigns</Link>
          </p>
        ) : (
          <Field label="Campaign" hint="Only active campaigns are listed" error={server.campaignId}>
            {(id, d) => (
              <Select id={id} aria-describedby={d} className={input} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label="Plan or service" optional error={errorFor('plan')}>
          {(id, d) => <Input id={id} aria-describedby={d} className={input} value={values.plan} onChange={set('plan')} onBlur={blur('plan')} placeholder="Uses the campaign’s first plan if empty" invalid={!!errorFor('plan')} />}
        </Field>
        <label className="flex cursor-pointer items-start gap-3 rounded-[12px] border border-[var(--border-default)] bg-white p-3.5">
          <input type="checkbox" checked={greet} onChange={(e) => setGreet(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-site-ink2" />
          <span className="min-w-0">
            <span className="block text-[14px] font-medium leading-5 text-site-ink2">Send the greeting message now</span>
            <span className="mt-0.5 block text-[13px] leading-[18px] text-site-ink/60">Off by default. The lead is added without being messaged.</span>
          </span>
        </label>
        {server._ && <p role="alert" className="text-[13px] font-medium text-red-600">{server._}</p>}
      </form>
    </Sheet>
  );
}
