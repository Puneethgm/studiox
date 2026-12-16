import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import type { GlofoxStatus } from './glofoxLogin';
import { IntegrationsClient } from './IntegrationsClient';

type Connection = { connected?: boolean; connection?: { crmProviderId: string } };
type Providers = { providers: { id: string; name: string }[] };

export default async function IntegrationsPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const platformAdmin = (await requireSession()).role === 'super_admin';
  const [studio, conn, prov, first, glofoxLogin] = await Promise.all([
    serverFetch<Studio>(`/api/v1/me/studios/${studioId}`),
    // The CRM endpoints are platform-only, so these two only work for a super admin; a business user gets null.
    platformAdmin ? serverFetch<Connection>(`/api/v1/admin/studios/${studioId}/crm-connections`).catch(() => null) : null,
    platformAdmin ? serverFetch<Providers>('/api/v1/admin/crm-providers').catch(() => null) : null,
    serverFetch<{ enabled?: boolean }>(`/api/v1/studios/${studioId}/messaging/settings/glofox-first-session`).catch(() => null),
    // Glofox login connection state (no secrets). null when the caller isn't allowed to manage integrations.
    serverFetch<GlofoxStatus>(`/api/v1/studios/${studioId}/integrations/glofox`).catch(() => null),
  ]);

  // Glofox is decided the way AppShell does it (the connected provider's name, else its id, matches /glofox/i). Where that
  // can't be read, the card still shows if the switch is already on, so it can always be turned off.
  const providerId = conn?.connected ? conn.connection?.crmProviderId : undefined;
  const providerName = prov?.providers?.find((p) => p.id === providerId)?.name ?? providerId ?? '';
  const connected = /glofox/i.test(providerName);

  return (
    <>
      <SectionHeader title="Integrations">Connect your own Meta and Google Ads developer apps.</SectionHeader>
      <IntegrationsClient
        studioId={studioId}
        studioSlug={studio.slug}
        initial={{
          metaAppId: studio.metaAppId ?? '',
          hasMetaAppSecret: !!studio.hasMetaAppSecret,
          googleClientId: studio.googleClientId ?? '',
          hasGoogleClientSecret: !!studio.hasGoogleClientSecret,
          hasGoogleDeveloperToken: !!studio.hasGoogleDeveloperToken,
        }}
        glofox={{ show: connected || first?.enabled === true, enabled: first ? !!first.enabled : null }}
        glofoxLogin={glofoxLogin}
      />
    </>
  );
}
