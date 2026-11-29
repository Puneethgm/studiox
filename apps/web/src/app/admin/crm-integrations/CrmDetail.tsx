'use client';

import * as Popover from '@radix-ui/react-popover';
import { Lock, MoreHorizontal, Rocket, User } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { Panel, Skeleton } from '../llm-monitoring/ui';
import { hasOp, readiness } from './crm-data';
import { OperationRow } from './OperationRow';
import { ProviderFormSheet } from './ProviderFormSheet';
import { findOp, opsOf, useCrm } from './store';
import { Meter, StatusPill, Tip } from './ui-bits';
import { AUTH_LABELS, OPERATION_CATALOG, type CrmProvider } from './types';

/** The selected CRM. The parent renders it with key={provider.id}, so switching CRMs never shows the previous one's data (spec 07 bug 1). */
export function CrmDetail({ provider, onAddByHand }: { provider: CrmProvider; onAddByHand: () => void }) {
  const { ops, api } = useCrm();
  const entry = ops[provider.id];
  const list = opsOf(entry);
  const r = readiness(list);
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [activating, setActivating] = useState(false);
  const canActivate = hasOp(list, 'create_lead');

  async function activate() {
    setActivating(true);
    const res = await api.activate(provider.id);
    setActivating(false);
    toast(res.ok ? `${provider.name} is active` : res.error, res.ok ? 'success' : 'error');
  }

  return (
    <Panel aria-label={`${provider.name} details`} className="p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 truncate font-display text-[22px] font-normal leading-8 tracking-[-0.01em] text-site-ink2 xl:text-[24px]">{provider.name}</h2>
        <StatusPill status={provider.status} />
        <Popover.Root open={menu} onOpenChange={setMenu}>
          <Popover.Trigger asChild>
            <button type="button" aria-label={`More actions for ${provider.name}`} className="ml-auto grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-site-ink2 shadow-[0_0_0_1px_rgba(3,3,2,.1)] transition-shadow hover:shadow-[0_0_0_1px_rgba(3,3,2,.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="end" sideOffset={6} collisionPadding={12} className="z-[60] w-52 rounded-[14px] border border-site-ink/[0.07] bg-white p-1.5 shadow-card-hover">
              {/* Deactivate and Delete draft are left out on purpose: the API has no such endpoints yet. */}
              <button type="button" onClick={() => { setMenu(false); onAddByHand(); }} className="flex h-10 w-full items-center rounded-[10px] px-3 text-left text-[15px] text-site-ink2 hover:bg-site-ink/[0.05] focus-visible:bg-site-ink/[0.05] focus-visible:outline-none">
                Add a CRM by hand
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      <dl className="mt-4 flex flex-wrap items-start gap-x-8 gap-y-4 border-y border-site-ink/[0.07] py-4">
        <Fact label="Base URL" className="min-w-0 basis-full sm:basis-auto sm:max-w-[240px]"><span className="block truncate font-mono text-[14px] text-site-ink2" title={provider.baseUrl}>{provider.baseUrl || '—'}</span></Fact>
        <Fact label="Sign-in" className="sm:border-l sm:border-site-ink/[0.07] sm:pl-8"><span className="text-[15px] text-site-ink2">{AUTH_LABELS[provider.authType]}</span></Fact>
        <Fact label="Fields each business enters" className="min-w-0 sm:border-l sm:border-site-ink/[0.07] sm:pl-8">
          {provider.authFieldDefs?.length ? (
            <span className="flex flex-wrap gap-1.5">
              {provider.authFieldDefs.map((f) => (
                <span key={f.key} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white px-2.5 text-[14px] text-site-ink2 shadow-[0_0_0_1px_rgba(3,3,2,.1)]">
                  {f.secret ? <Lock className="h-3 w-3 text-site-ink/60" aria-label="Secret" /> : <User className="h-3 w-3 text-site-ink/60" aria-hidden="true" />}
                  {f.label || f.key}
                </span>
              ))}
            </span>
          ) : <span className="text-[15px] text-site-ink/60">—</span>}
        </Fact>
        <Button variant="secondary" size="md" className="ml-auto" onClick={() => setEditing(true)}>Edit</Button>
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-[15px] font-medium text-site-ink2">Readiness</span>
        {entry === undefined ? <span className="h-2 w-[264px] max-w-full animate-pulse rounded-full bg-site-ink/[.08]" /> : <Meter wide states={r.states} className="w-[264px] max-w-full" />}
        <span className="text-[14px] text-site-ink/60">{r.found} of {r.total} mapped · {r.reviewed} reviewed</span>
      </div>

      <div className="mt-3">
        {entry === undefined ? (
          <div role="status" aria-label="Loading operations" className="space-y-2 py-1">{OPERATION_CATALOG.map((c) => <Skeleton key={c.key} className="h-11 rounded-[12px]" />)}</div>
        ) : entry === 'failed' ? (
          <div className="flex items-center justify-between gap-3 rounded-[14px] bg-site-ink/[.04] px-4 py-4">
            <p className="text-[15px] text-site-ink/70">Couldn’t load this CRM’s operations.</p>
            <Button size="sm" variant="secondary" onClick={() => api.loadOps(provider.id)}>Try again</Button>
          </div>
        ) : (
          OPERATION_CATALOG.map((spec) => <OperationRow key={spec.key} providerId={provider.id} spec={spec} operation={findOp(entry, spec.key)} />)
        )}
      </div>

      {provider.status === 'draft' && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-site-ink/[0.07] pt-4">
          {/* A disabled button swallows pointer events, so the tooltip hangs off a wrapper. */}
          <Tip label={canActivate ? 'Make this CRM available to businesses' : 'Map Create lead first'}>
            <Button loading={activating} disabled={!canActivate} onClick={activate} leftIcon={<Rocket className="h-4 w-4" />}>Activate</Button>
          </Tip>
          <p className="text-[14px] text-site-ink/60">Businesses can connect to a CRM once it’s active.</p>
        </div>
      )}

      <ProviderFormSheet open={editing} onClose={() => setEditing(false)} provider={provider} />
    </Panel>
  );
}

function Fact({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="mb-1 text-[13px] leading-4 text-site-ink/60">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
