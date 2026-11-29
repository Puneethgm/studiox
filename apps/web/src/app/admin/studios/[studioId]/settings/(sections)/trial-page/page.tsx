import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { TrialPageClient } from './TrialPageClient';

// The drag-and-drop builder is its own full page at ./edit (screen 36); this section only links to it and holds the page media.
export default async function TrialPageSection({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  return (
    <>
      <SectionHeader title="Trial page">Edit the page customers use to book a trial, and the media at the top of it.</SectionHeader>
      <TrialPageClient studioId={studioId} />
    </>
  );
}
