import { serverFetch } from '@/lib/auth';
import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import type { ExternalLeadsSheet } from '../../actions';
import { ImportSheetsCard } from './ImportSheetsCard';
import { SyncCard, type SyncSettings } from './SyncCard';

// A failed load throws to this section's error.tsx.
export default async function GoogleSheetsPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const [sync, imports] = await Promise.all([
    serverFetch<SyncSettings>(`/api/v1/studios/${studioId}/leads/sheets-settings`),
    serverFetch<{ sheets?: ExternalLeadsSheet[] }>(`/api/v1/studios/${studioId}/leads/external-sheets`),
  ]);
  return (
    <>
      <SectionHeader title="Google Sheets">Copy new leads into a sheet, and bring in leads from sheets you share with us.</SectionHeader>
      <div className="space-y-4">
        <SyncCard studioId={studioId} initial={sync} />
        <ImportSheetsCard studioId={studioId} initial={imports.sheets ?? []} />
      </div>
    </>
  );
}
