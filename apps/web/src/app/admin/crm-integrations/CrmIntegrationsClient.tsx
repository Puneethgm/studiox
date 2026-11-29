'use client';

import { Plus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { HeaderActions } from '@/components/HeaderActions';
import { Panel } from '../llm-monitoring/ui';
import { AddCrmSheet } from './AddCrmSheet';
import { ConnectBusiness } from './ConnectBusiness';
import { CrmDetail } from './CrmDetail';
import { DocReadingAi } from './DocReadingAi';
import { ProviderFormSheet } from './ProviderFormSheet';
import { useCrm } from './store';
import { Switchboard } from './Switchboard';

/**
 * Put the selected CRM in the address (?crm=) without asking the server for the page again. The state argument must be
 * null: Next only syncs useSearchParams for history calls that don't hand back its own state object.
 */
function setCrmParam(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('crm', id);
  window.history.replaceState(null, '', url);
}

export function CrmIntegrationsClient() {
  const { providers } = useCrm();
  const param = useSearchParams().get('crm');
  const [adding, setAdding] = useState(false);
  const [byHand, setByHand] = useState(false);

  // ?crm= wins; otherwise the first active CRM, otherwise the first one.
  const selected = providers.find((p) => p.id === param) ?? providers.find((p) => p.status === 'active') ?? providers[0];

  return (
    <div className="space-y-5 pb-4">
      <HeaderActions>
        <Button onClick={() => setAdding(true)} aria-label="Add CRM" leftIcon={<Plus className="h-[18px] w-[18px]" />} className="px-2.5 sm:px-4">
          <span className="hidden sm:inline">Add CRM</span>
        </Button>
      </HeaderActions>

      <Switchboard selectedId={selected?.id ?? null} onSelect={setCrmParam} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_380px] min-[1480px]:grid-cols-[minmax(0,1fr)_424px] xl:items-start">
        {selected ? (
          <CrmDetail key={selected.id} provider={selected} onAddByHand={() => setByHand(true)} />
        ) : (
          <Panel className="flex flex-col items-center px-6 py-12 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/sidebar-plant.webp" alt="" className="h-24 w-auto" />
            <h2 className="mt-4 font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">Add your first CRM</h2>
            <p className="mt-1 max-w-[380px] text-[14px] leading-5 text-site-ink/60">Add a CRM by dropping in its API docs. The AI drafts the mappings and you check them before anything goes live.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <Button onClick={() => setAdding(true)} leftIcon={<Plus className="h-4 w-4" />}>Add CRM</Button>
              <Button variant="secondary" onClick={() => setByHand(true)}>Add by hand</Button>
            </div>
          </Panel>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)]">
          <ConnectBusiness onOpenCrm={setCrmParam} />
          <DocReadingAi />
        </div>
      </div>

      <AddCrmSheet open={adding} onClose={() => setAdding(false)} onDrafted={(p) => setCrmParam(p.id)} />
      <ProviderFormSheet open={byHand} onClose={() => setByHand(false)} onCreated={(p) => setCrmParam(p.id)} />
    </div>
  );
}
