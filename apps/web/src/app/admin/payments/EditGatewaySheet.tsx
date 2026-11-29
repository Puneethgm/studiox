'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Field, TextField } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import { WebhookUrl } from './GatewayCard';
import { gatewayMode, type Gateway } from './lib';
import { PRODUCT } from '@/config/InfAIraSocial';

type Values = { account: string; pk: string; sk: string; whsec: string };
type Errors = Partial<Record<keyof Values, string>>;

const PLATFORM_INTRO = `These keys collect the plan payments businesses make to ${PRODUCT.name}. Find them in your Stripe dashboard under Developers.`;

/**
 * Right-hand sheet to connect or edit a Stripe account's credentials. Saved secrets are never sent back unless replaced.
 * The platform page uses the defaults (studio id `global`); a business passes its own `studioId`, copy and toast, shows its
 * `webhookUrl`, and sets `confirmDiscard` so closing with unsaved edits asks "Discard changes?".
 */
export function EditGatewaySheet({
  open, gateway, onClose, onSaved,
  studioId = 'global', label = 'Platform gateway', intro = PLATFORM_INTRO, submitLabel = 'Save gateway',
  toastFor = () => 'Platform gateway saved', webhookUrl, confirmDiscard,
}: {
  open: boolean; gateway: Gateway | null; onClose: () => void; onSaved: () => void;
  studioId?: string; label?: string; intro?: string; submitLabel?: string;
  /** The success toast; `firstTime` is true when nothing was connected before. */
  toastFor?: (firstTime: boolean) => string; webhookUrl?: string; confirmDiscard?: boolean;
}) {
  const [v, setV] = useState<Values>({ account: '', pk: '', sk: '', whsec: '' });
  const [replace, setReplace] = useState({ sk: false, whsec: false });
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const hasSk = !!gateway?.hasStripeSecretKey, hasWh = !!gateway?.hasStripeWebhookSecret;
  useEffect(() => {
    if (!open) return;
    setV({ account: gateway?.stripeAccountId ?? '', pk: gateway?.stripePublishableKey ?? '', sk: '', whsec: '' });
    setReplace({ sk: !hasSk, whsec: !hasWh }); // nothing saved yet → the field is simply empty and required
    setErrors({}); setServerError(''); setSaving(false);
  }, [open, gateway, hasSk, hasWh]);

  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement>) => { setV((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); setServerError(''); };

  function validate(): Errors {
    const e: Errors = {};
    const mode = (k: string) => (k.startsWith('pk_live_') || k.startsWith('sk_live_') ? 'live' : k.startsWith('pk_test_') || k.startsWith('sk_test_') ? 'test' : null);
    if (!v.account.startsWith('acct_')) e.account = 'The account ID starts with acct_';
    if (!v.pk.startsWith('pk_')) e.pk = 'The publishable key starts with pk_';
    if (replace.sk && !v.sk.startsWith('sk_')) e.sk = 'The secret key starts with sk_';
    if (replace.whsec && !v.whsec.startsWith('whsec_')) e.whsec = 'The webhook secret starts with whsec_';
    if (!e.pk && !e.sk && replace.sk && mode(v.pk) !== mode(v.sk)) e.sk = 'The publishable and secret keys must both be live or both be test';
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setServerError('');
    try {
      await api(`/api/v1/me/studios/${studioId}/payments/stripe`, {
        method: 'POST',
        // Saved secrets stay out of the request unless they were replaced; bullet characters are never sent.
        json: { stripeAccountId: v.account.trim(), stripePublishableKey: v.pk.trim(), ...(replace.sk ? { stripeSecretKey: v.sk.trim() } : {}), ...(replace.whsec ? { stripeWebhookSecret: v.whsec.trim() } : {}) },
      });
      onClose();
      toast(toastFor(!hasSk));
      onSaved();
    } catch (err) {
      setServerError(err instanceof ApiError || err instanceof Error ? err.message : 'Couldn’t save the gateway');
    } finally { setSaving(false); }
  }

  const mode = gatewayMode(v.pk);
  // Esc, the backdrop, the X and Cancel all come through here.
  const dirty = v.account !== (gateway?.stripeAccountId ?? '') || v.pk !== (gateway?.stripePublishableKey ?? '') || v.sk !== '' || v.whsec !== '';
  async function requestClose() {
    if (confirmDiscard && dirty && !saving && !(await confirmDialog({ title: 'Discard changes?', message: 'Your edits to the Stripe credentials won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }
  return (
    <Dialog open={open} onClose={() => void requestClose()} placement="right" widthClassName="max-w-[440px]" label={label}>
      <DialogHeader title={hasSk ? 'Edit credentials' : 'Connect Stripe'} onClose={() => void requestClose()} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-6">
          <p className="text-[14px] leading-relaxed text-site-ink/60">{intro}</p>
          <Field label="Account ID" error={errors.account}>{(id, d) => <TextField id={id} aria-describedby={d} invalid={!!errors.account} value={v.account} onChange={set('account')} placeholder="acct_…" autoComplete="off" spellCheck={false} className="font-mono" />}</Field>
          <Field label="Publishable key" error={errors.pk} hint={mode ? (mode === 'live' ? 'Live mode' : 'Test mode') : undefined}>{(id, d) => <TextField id={id} aria-describedby={d} invalid={!!errors.pk} value={v.pk} onChange={set('pk')} placeholder="pk_live_… or pk_test_…" autoComplete="off" spellCheck={false} className="font-mono" />}</Field>
          <SecretField label="Secret key" placeholder="sk_live_… or sk_test_…" saved={hasSk} replacing={replace.sk} onReplace={() => setReplace((r) => ({ ...r, sk: true }))} value={v.sk} onChange={set('sk')} error={errors.sk} />
          <SecretField label="Webhook secret" placeholder="whsec_…" saved={hasWh} replacing={replace.whsec} onReplace={() => setReplace((r) => ({ ...r, whsec: true }))} value={v.whsec} onChange={set('whsec')} error={errors.whsec} />
          {webhookUrl !== undefined && <WebhookUrl url={webhookUrl} />}
          {serverError && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[14px] font-medium text-red-700">{serverError}</p>}
        </div>
        <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
          <Button variant="glass" size="lg" onClick={() => void requestClose()}>Cancel</Button>
          <Button type="submit" size="lg" loading={saving}>{saving ? 'Saving…' : submitLabel}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** A secret: shows "Saved ••••" with a Replace link until the user chooses to type a new one. */
function SecretField({ label, placeholder, saved, replacing, onReplace, value, onChange, error }: { label: string; placeholder: string; saved: boolean; replacing: boolean; onReplace: () => void; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; error?: string }) {
  if (saved && !replacing) {
    return (
      <div>
        <p className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{label}</p>
        <div className="flex h-11 items-center justify-between rounded-[12px] border border-[var(--border-default)] bg-site-paper px-3.5 text-[14px]">
          <span className="text-site-ink/60">Saved ••••</span>
          <Button variant="ghost" size="sm" onClick={onReplace} className="-mr-2">Replace</Button>
        </div>
      </div>
    );
  }
  return <Field label={label} error={error}>{(id, d) => <TextField id={id} aria-describedby={d} type="password" invalid={!!error} value={value} onChange={onChange} placeholder={placeholder} autoComplete="off" spellCheck={false} className="font-mono" />}</Field>;
}
