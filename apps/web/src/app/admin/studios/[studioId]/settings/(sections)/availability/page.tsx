import { serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { AvailabilityClient } from './AvailabilityClient';

// A failed load throws to this section's error.tsx.
export default async function AvailabilityPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const studio = await serverFetch<Studio>(`/api/v1/me/studios/${studioId}`);
  return (
    <>
      <SectionHeader title="Opening hours">The times customers can book each week, and the time zone they are in.</SectionHeader>
      <AvailabilityClient studioId={studioId} slug={studio.slug} slots={studio.availabilitySlots} timezone={studio.availabilityTimezone} />
    </>
  );
}
