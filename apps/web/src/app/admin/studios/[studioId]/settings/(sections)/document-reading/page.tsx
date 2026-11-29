import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { serverFetch } from '@/lib/auth';
import { DocumentReadingClient } from './DocumentReadingClient';

// A failed load throws to this section's error.tsx ("Document reading didn't load").
export default async function DocumentReadingPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const key = await serverFetch<{ hasApiKey?: boolean; keySuffix?: string }>(`/api/v1/me/studios/${studioId}/mistral-key`);
  return (
    <>
      <SectionHeader title="Document reading">How your business reads text from photos and screenshots.</SectionHeader>
      <DocumentReadingClient studioId={studioId} initial={{ hasApiKey: !!key.hasApiKey, keySuffix: key.keySuffix }} />
    </>
  );
}
