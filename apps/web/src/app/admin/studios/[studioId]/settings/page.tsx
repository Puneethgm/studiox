import { redirect } from 'next/navigation';

// Old links: /settings, /settings?tab=… (the Settings modal's tab ids) and
// /settings?upgrade=success (the Stripe return) land on the matching section.
const TAB_TO_SECTION: Record<string, string> = {
  general: 'general',
  plans: 'plans',
  offers: 'offers',
  availability: 'availability',
  booking: 'trial-page',
  sheets: 'google-sheets',
  integrations: 'integrations',
  'ai-assistant': 'document-reading',
  security: 'security',
  billing: 'billing',
};

export default async function SettingsIndex({
  params,
  searchParams,
}: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<{ tab?: string; upgrade?: string }>;
}) {
  const { studioId } = await params;
  const { tab, upgrade } = await searchParams;
  const section = (tab && TAB_TO_SECTION[tab]) || (upgrade ? 'billing' : 'general');
  redirect(`/admin/studios/${studioId}/settings/${section}${upgrade ? `?upgrade=${encodeURIComponent(upgrade)}` : ''}`);
}
