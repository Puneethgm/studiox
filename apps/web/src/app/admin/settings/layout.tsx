import { Suspense } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { requireRole, serverFetch } from '@/lib/auth';
import { RAIL_SOURCES, railCaptions } from './railCaptions';
import { SettingsRail } from './SettingsRail';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata = { title: `Settings · ${PRODUCT.name} admin` };

/** The rail's captions: five reads at once, each allowed to fail on its own. A login or 2FA redirect still goes through. */
async function RailWithCaptions() {
  const results = await Promise.allSettled(RAIL_SOURCES.map((path) => serverFetch<unknown>(path)));
  return <SettingsRail captions={railCaptions(results.map((r) => { if (r.status === 'fulfilled') return r.value; unstable_rethrow(r.reason); return undefined; }))} />;
}

// Platform settings are super-admin only. A business admin or staff member who lands here (a typed URL, an old link)
// is sent to their own business dashboard instead (requireRole).
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireRole('super_admin');
  return (
    // No max width: the page's edges line up with the top bar's.
    <div className="w-full pb-12 pt-3 lg:grid lg:grid-cols-[224px_minmax(0,1fr)] lg:gap-6">
      {/* The rail shows at once and the captions stream in, so five reads never hold up a section. */}
      <Suspense fallback={<SettingsRail captions={{}} />}>
        <RailWithCaptions />
      </Suspense>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
