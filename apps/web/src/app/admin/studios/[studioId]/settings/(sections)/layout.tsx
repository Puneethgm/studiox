import { HeaderActions } from '@/components/HeaderActions';
import { buttonClass } from '@/components/ui/Button';
import { serverFetch } from '@/lib/auth';
import type { Campaign, Studio } from '@/lib/types';
import { BusinessSettingsMenu } from '../BusinessSettingsMenu';

/**
 * Business Settings: one route per section, a section menu on the left and plain cards on the right (the same layout as
 * platform Settings, screen 08). The trial page builder lives outside this group so it can use the full width (screen 36).
 * Titles come from studios/[studioId]/layout.tsx ("Settings"); each section sets its own with generateMetadata.
 */
export default async function BusinessSettingsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  // "Preview public page" opens the business's live form, so it needs a campaign to point at.
  const [studio, campaigns] = await Promise.all([
    serverFetch<Studio>(`/api/v1/me/studios/${studioId}`).catch(() => null),
    serverFetch<{ campaigns: Campaign[] }>(`/api/v1/studios/${studioId}/campaigns`).catch(() => null),
  ]);
  const campaign = campaigns?.campaigns?.find((c) => c.active) ?? campaigns?.campaigns?.[0];
  const previewHref = studio && campaign ? `/l/${studio.slug}/${campaign.slug}` : null;

  return (
    <div className="mx-auto w-full max-w-[1180px] pb-12 pt-3 lg:grid lg:grid-cols-[224px_minmax(0,1fr)] lg:gap-8">
      {previewHref && (
        <HeaderActions>
          <a href={previewHref} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>Preview public page</a>
        </HeaderActions>
      )}
      <BusinessSettingsMenu />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
