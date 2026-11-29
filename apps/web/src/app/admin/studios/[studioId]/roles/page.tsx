import { unstable_rethrow } from 'next/navigation';
import { NoAccess } from '@/components/ui/NoAccess';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Permission, StudioRole, StudioUser } from '@/lib/types';
import { holdersByRole } from './data';
import { RolesClient } from './RolesClient';

export const dynamic = 'force-dynamic';

// A business's roles (spec 33): which parts of the workspace a teammate with that role can see, and how many teammates hold each one.
// Staff never get here: the shell shows NoAccess for Roles (businessNav's adminOnly), and the API answers 403, which error.tsx shows the
// same way. A failed read of the roles or the team goes to error.tsx ("Try again"), never to an empty table. The permission catalog is
// only used for labels and the Access list, so if it can't be read the page falls back to the built-in section names instead of failing.
// The browser tab ("Roles · {Business}") is set for every business page by ../layout.tsx.
export default async function RolesPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const me = await requireSession();
  if (me.role === 'studio_staff') return <NoAccess section="Roles" homeHref="/admin" />;

  // Demo only: ?demo=error fails the load; ?demo=many reads the team with 40 more teammates (bigger counts).
  const raw = (await searchParams).demo;
  const demo = isMockMode() && typeof raw === 'string' ? raw : '';
  if (demo === 'error') throw new Error(`API /api/v1/studios/${studioId}/roles: 500`);

  const [{ roles }, { users }, permissions] = await Promise.all([
    serverFetch<{ roles: StudioRole[] }>(`/api/v1/studios/${studioId}/roles`),
    serverFetch<{ users: StudioUser[] }>(`/api/v1/studios/${studioId}/users${demo === 'many' ? '?demo=many' : ''}`),
    serverFetch<{ permissions?: Permission[] }>('/api/v1/permissions').then((r) => r.permissions ?? [], (e: unknown) => { unstable_rethrow(e); return [] as Permission[]; }),
  ]);

  // Only the names of the teammates who hold each role go to the browser, not the whole team.
  return <RolesClient studioId={studioId} roles={roles ?? []} holders={holdersByRole(users ?? [])} permissions={permissions} />;
}
