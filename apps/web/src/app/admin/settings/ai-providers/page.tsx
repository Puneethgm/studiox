import { SectionHeader } from '../SectionHeader';
import { getPlatformAIModels } from '../ai-provider-actions';
import { ProvidersClient } from './ProvidersClient';
import { defaultProvider, isProvider, toMap } from './providerState';

export default async function AIProvidersPage({ searchParams }: { searchParams: Promise<{ provider?: string }> }) {
  const [{ provider }, res] = await Promise.all([searchParams, getPlatformAIModels()]);
  const providers = res.ok ? res.providers : [];
  return (
    <>
      <SectionHeader title="AI providers">Shared by every business. Providers are tried in this order; if one fails, the next is used.</SectionHeader>
      <ProvidersClient
        initial={providers}
        loadError={res.ok ? undefined : res.error}
        initialOpen={isProvider(provider) ? provider : defaultProvider(toMap(providers))}
      />
    </>
  );
}
