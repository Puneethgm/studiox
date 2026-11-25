import { SettingsTabs } from './SettingsTabs';

export const metadata = {
  title: 'Platform Settings | 1herosocial.ai',
};

// The title already shows in the top bar's own row (same row as the
// profile menu) — see Topbar in AppShell.tsx, which maps /admin/settings
// to the gear icon + "Settings" label. No second, duplicate header block
// here, matching the Studios page.
export default function SettingsPage() {
  return (
    <div className="space-y-8 pb-12">
      <SettingsTabs />
    </div>
  );
}
