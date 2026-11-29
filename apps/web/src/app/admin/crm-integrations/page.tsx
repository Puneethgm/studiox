import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import { CrmIntegrationsClient } from './CrmIntegrationsClient';
import { CrmStoreProvider } from './store';
import type { AiTaskConfig, CrmProvider } from './types';
import { CRM_DOC_PARSING_PURPOSE } from './types';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `CRM integrations · ${PRODUCT.name} admin` };

export default async function CrmIntegrationsPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const me = await requireSession();
  // Backend-enforced too (super-admin-only route group) — this redirect is just so a non-super-admin never sees a
  // generic error-boundary crash for what's really "you can't be here."
  if (me.role !== 'super_admin') {
    redirect(me.studioId ? `/admin/studios/${me.studioId}` : '/admin/studios');
  }
  // Demo only (ignored outside mock mode): ?demo=empty = no CRMs; ?demo=scale = 352 businesses, 100 of them on Glofox;
  // ?demo=nobulk = the same 352 businesses but no bulk connections endpoint (counts unknown).
  const v = isMockMode() ? (await searchParams).demo : undefined;
  const demo = v === 'empty' || v === 'scale' || v === 'nobulk' ? v : '';

  const [{ providers }, { studios }, aiConfig] = await Promise.all([
    serverFetch<{ providers: CrmProvider[] }>(`/api/v1/admin/crm-providers${demo === 'empty' ? '?demo=empty' : ''}`),
    serverFetch<{ studios: Studio[] }>(`/api/v1/admin/studios${demo === 'scale' || demo === 'nobulk' ? '?demo=scale' : ''}`),
    serverFetch<AiTaskConfig>(`/api/v1/admin/ai-task-configs/${CRM_DOC_PARSING_PURPOSE}`),
  ]);

  // The store takes it from here: every write updates it, so nothing below re-reads the server.
  return (
    <CrmStoreProvider providers={providers ?? []} studios={(studios ?? []).filter((s) => s.active)} aiConfig={aiConfig} demo={demo === 'scale' ? 'scale' : ''}>
      <CrmIntegrationsClient />
    </CrmStoreProvider>
  );
}
