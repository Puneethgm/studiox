'use client';

import { useParams } from 'next/navigation';
import { SettingsMenu } from '@/app/admin/settings/SettingsMenu';
import { BUSINESS_SETTINGS_SECTIONS } from './sections';

/** The platform Settings menu (screen 08), pointed at this business's routes. */
export function BusinessSettingsMenu() {
  const { studioId } = useParams<{ studioId: string }>();
  return <SettingsMenu sections={BUSINESS_SETTINGS_SECTIONS} base={`/admin/studios/${studioId}/settings`} />;
}
