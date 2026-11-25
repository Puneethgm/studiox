import { serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import { CrmIntegrationsClient } from './CrmIntegrationsClient';
import type { AiTaskConfig, CrmProvider } from './types';
import { CRM_DOC_PARSING_PURPOSE } from './types';

export const metadata = { title: 'CRM Integrations | 1herosocial.ai' };

// The title already shows in the top bar's own row — see Topbar in
// AppShell.tsx, which now maps /admin/crm-integrations to the Link2 icon +
// "CRM Integrations" label. No second, duplicate header block here.
export default async function CrmIntegrationsPage() {
  const [{ providers }, { studios }, aiConfig] = await Promise.all([
    serverFetch<{ providers: CrmProvider[] }>('/api/v1/admin/crm-providers'),
    serverFetch<{ studios: Studio[] }>('/api/v1/admin/studios'),
    serverFetch<AiTaskConfig>(`/api/v1/admin/ai-task-configs/${CRM_DOC_PARSING_PURPOSE}`),
  ]);

  return (
    <div className="space-y-8 pb-12">
      <p className="text-xs font-semibold text-[var(--text-secondary)]">
        Onboard a new CRM by uploading its API docs, review what it can do, then connect it to a studio. No code changes needed to add a new CRM.
      </p>
      <CrmIntegrationsClient
        initialProviders={providers ?? []}
        studios={(studios ?? []).filter((s) => s.active)}
        initialAiConfig={aiConfig}
      />
    </div>
  );
}
