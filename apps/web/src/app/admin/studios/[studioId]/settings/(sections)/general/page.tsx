import { headers } from 'next/headers';
import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Campaign, Studio } from '@/lib/types';
import { AccessCard } from './AccessCard';
import { BrandCard } from './BrandCard';
import { DeleteBusinessCard } from './DeleteBusinessCard';
import { ContactCard, IdentityCard, MoneyCard } from './ProfileCards';

export default async function GeneralPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  // A failed business load throws to this section's error.tsx. The campaign is only needed to link the preview's button, so it may fail quietly.
  const [me, studio, campaigns, h] = await Promise.all([
    requireSession(),
    serverFetch<Studio>(`/api/v1/me/studios/${studioId}`),
    serverFetch<{ campaigns: Campaign[] }>(`/api/v1/studios/${studioId}/campaigns`).catch(() => null),
    headers(),
  ]);
  const campaign = campaigns?.campaigns?.find((c) => c.active) ?? campaigns?.campaigns?.[0];
  const { id, slug, name, contactEmail, contactPhone, currency, trialAmountSgd, brandColor, logoUrl, active, managedBy1Hero } = studio;
  const general = { id, slug, name, contactEmail, contactPhone, currency, trialAmountSgd, brandColor, logoUrl, active, managedBy1Hero };

  return (
    <>
      <SectionHeader title="General">Your business’s name, contact details, money and brand.</SectionHeader>
      <div className="space-y-4">
        <IdentityCard studio={general} />
        <ContactCard studio={general} acceptLanguage={h.get('accept-language') ?? ''} />
        <MoneyCard studio={general} />
        <BrandCard studio={general} previewHref={campaign ? `/l/${slug}/${campaign.slug}` : null} />
        <AccessCard studio={general} role={me.role} />
        <DeleteBusinessCard studioId={id} />
      </div>
    </>
  );
}
