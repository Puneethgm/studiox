import { redirect } from 'next/navigation';

export default function PlatformSettingsIndex() {
  redirect('/admin/settings/ai-providers');
}
