'use client';

import Link from 'next/link';
import { Link2, Unlink } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { FieldError, Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { formatDate } from '@/lib/datetime';
import { Panel, PanelTitle } from '../llm-monitoring/ui';
import { useCrm } from './store';
import { Combobox } from './ui-bits';
import type { CrmProvider } from './types';
import type { Studio } from '@/lib/types';

export function ConnectBusiness({ onOpenCrm }: { onOpenCrm: (id: string) => void }) {
  const { studios, providers, conns, studioId, api } = useCrm();
  const comboId = useId();
  const studio = studios.find((s) => s.id === studioId) ?? studios[0];
  const conn = studio ? conns[studio.id] : undefined;
  // Above 50 businesses nothing is pre-checked, so ask about this one when it's picked.
  useEffect(() => { if (studio && !conns[studio.id]) void api.ensureConnection(studio.id); }, [studio, conns, api]);
  const active = providers.filter((p) => p.status === 'active');
  // A connection to a CRM that isn't in the list can't be shown or disconnected, so it counts as not connected.
  const connected = conn?.kind === 'connected' ? providers.find((p) => p.id === conn.crmProviderId) : undefined;

  return (
    <Panel id="connect-business" className="p-5">
      <PanelTitle>Connect a business</PanelTitle>

      {!studio ? (
        // Fixes spec 07 bug 5: no active businesses is its own state, and nothing calls the API without an id.
        <div className="mt-4 rounded-[14px] bg-site-ink/[.04] px-4 py-5">
          <p className="text-[15px] font-medium text-site-ink2">No active businesses yet</p>
          <p className="mt-0.5 text-[14px] leading-5 text-site-ink/60">A business has to be active before it can use a CRM.</p>
          <Link href="/admin/studios" className="mt-2 inline-block text-[14px] font-medium text-site-ink2 underline underline-offset-2">Go to Businesses</Link>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <Label htmlFor={comboId} className="sr-only">Business</Label>
          <Combobox id={comboId} label="Business" placeholder="Choose a business" searchPlaceholder="Search businesses" items={studios.map((s) => ({ id: s.id, label: s.name }))} value={studio.id} onChange={api.pickStudio} />

          {conn?.kind === 'loading' || !conn ? (
            <div role="status" aria-label="Checking the connection" className="h-[68px] animate-pulse rounded-[14px] bg-site-ink/[.05]" />
          ) : conn.kind === 'failed' ? (
            <div className="flex items-center justify-between gap-3 rounded-[14px] bg-site-ink/[.04] px-4 py-3.5">
              <p className="text-[14px] leading-5 text-site-ink/70">Couldn’t check this business’s connection.</p>
              <Button size="sm" variant="secondary" onClick={() => api.retryConnection(studio.id)}>Retry</Button>
            </div>
          ) : conn.kind === 'connected' && connected ? (
            <ConnectedBox studio={studio} provider={connected} connectedAt={conn.connectedAt} />
          ) : active.length === 0 ? (
            <NoActiveCrm drafts={providers.filter((p) => p.status === 'draft')} onOpenCrm={onOpenCrm} />
          ) : (
            // Remount per business + CRM so typed credentials never leak across them.
            <ConnectForm key={studio.id} studio={studio} active={active} />
          )}
        </div>
      )}
    </Panel>
  );
}

function ConnectedBox({ studio, provider, connectedAt }: { studio: Studio; provider: CrmProvider; connectedAt?: string }) {
  const { api } = useCrm();
  const [busy, setBusy] = useState(false);
  const since = connectedAt ? formatDate(connectedAt) : null;
  const crmName = provider.name;

  async function disconnect() {
    const ok = await confirmDialog({
      title: `Disconnect ${studio.name} from ${crmName}?`,
      message: 'New leads stop syncing to the CRM.',
      confirmLabel: 'Disconnect', destructive: true, icon: Unlink,
    });
    if (!ok) return;
    setBusy(true);
    const r = await api.disconnect(studio.id, provider.id);
    setBusy(false);
    toast(r.ok ? `${studio.name} disconnected from ${crmName}` : r.error, r.ok ? 'success' : 'error');
  }

  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-site-mint/70 px-4 py-3.5">
      <span aria-hidden="true" className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="absolute inset-0 rounded-full bg-emerald-500/50 motion-safe:animate-ping" />
        <span className="relative h-2.5 w-2.5 rounded-full bg-emerald-600" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium leading-5 text-site-ink2">Connected to {crmName}</p>
        {since && <p className="text-[13px] leading-4 text-site-ink/60">Since {since}</p>}
      </div>
      <Button size="sm" variant="secondary" loading={busy} onClick={disconnect} leftIcon={<Unlink className="h-3.5 w-3.5" />}>Disconnect</Button>
    </div>
  );
}

function NoActiveCrm({ drafts, onOpenCrm }: { drafts: CrmProvider[]; onOpenCrm: (id: string) => void }) {
  const first = drafts[0];
  return (
    <div className="rounded-[14px] bg-site-ink/[.04] px-4 py-5">
      <p className="text-[15px] font-medium text-site-ink2">{first ? 'Activate a CRM first' : 'Add a CRM first'}</p>
      <p className="mt-0.5 text-[14px] leading-5 text-site-ink/60">{first ? 'Businesses can only connect to an active CRM.' : 'Use Add CRM at the top to draft one from its docs.'}</p>
      {first && <button type="button" onClick={() => onOpenCrm(first.id)} className="mt-2 text-[14px] font-medium text-site-ink2 underline underline-offset-2">Review {first.name}</button>}
    </div>
  );
}

function ConnectForm({ studio, active }: { studio: Studio; active: CrmProvider[] }) {
  const { api } = useCrm();
  const uid = useId();
  const [picked, setPicked] = useState(active[0]!.id);
  // Always resolve from the live list: an activated CRM shows up here without a reload (spec 07 bug 4).
  const provider = active.find((p) => p.id === picked) ?? active[0]!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const missing = Object.fromEntries(provider.authFieldDefs.filter((f) => !values[f.key]?.trim()).map((f) => [f.key, `Enter the ${(f.label || f.key).toLowerCase()}`]));
    setErrors(missing);
    setFormError(null);
    if (Object.keys(missing).length) return;
    setBusy(true);
    const r = await api.connect(studio.id, provider.id, Object.fromEntries(provider.authFieldDefs.map((f) => [f.key, values[f.key]!.trim()])));
    setBusy(false);
    if (r.ok) toast(`${studio.name} connected to ${provider.name}`);
    else setFormError(r.error);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <div>
        <Label htmlFor={`${uid}-crm`}>CRM</Label>
        <Select id={`${uid}-crm`} value={provider.id} onChange={(e) => { setPicked(e.target.value); setValues({}); setErrors({}); }}>
          {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </div>
      {provider.authFieldDefs.map((f) => (
        <div key={f.key}>
          <Label htmlFor={`${uid}-${f.key}`}>{f.label || f.key}</Label>
          <Input
            id={`${uid}-${f.key}`} type={f.secret ? 'password' : 'text'} autoComplete="off" value={values[f.key] ?? ''} invalid={!!errors[f.key]}
            aria-describedby={errors[f.key] ? `${uid}-${f.key}-err` : undefined}
            onChange={(e) => { setValues((v) => ({ ...v, [f.key]: e.target.value })); setErrors((x) => ({ ...x, [f.key]: '' })); }}
          />
          <div id={`${uid}-${f.key}-err`}><FieldError message={errors[f.key]} /></div>
        </div>
      ))}
      {formError && <p role="alert" className="text-[14px] font-medium text-red-600">{formError}</p>}
      <Button type="submit" loading={busy} leftIcon={<Link2 className="h-4 w-4" />} className="w-full">Connect</Button>
    </form>
  );
}
