import { unstable_rethrow } from 'next/navigation';
import { NoAccess } from '@/components/ui/NoAccess';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Permission, StudioRole, StudioUser } from '@/lib/types';
import { UsersClient } from './UsersClient';

export const dynamic = 'force-dynamic';

// A business's team (spec 32): who can sign in, with which role, and who is still waiting to set a password.
// Staff never get here: the shell shows NoAccess for Team (businessNav's adminOnly), and the API answers 403, which error.tsx shows the
// same way. A failed read of the team or the roles goes to error.tsx ("Try again"), never to an empty table. The permission catalog is
// only used for the "What this role can see" chips, so if it can't be read the chips fall back to readable keys instead of failing the page.
// The browser tab ("Team · {Business}") is set for every business page by ../layout.tsx.
export default async function UsersPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const me = await requireSession();
  if (me.role === 'studio_staff') return <NoAccess section="Team" homeHref="/admin" />;

  // Demo only: ?demo=error fails the load; ?demo=many adds 40 teammates (two pages).
  const raw = (await searchParams).demo;
  const demo = isMockMode() && typeof raw === 'string' ? raw : '';
  if (demo === 'error') throw new Error(`API /api/v1/studios/${studioId}/users: 500`);

  const [{ users }, { roles }, permissions] = await Promise.all([
    serverFetch<{ users: StudioUser[] }>(`/api/v1/studios/${studioId}/users${demo === 'many' ? '?demo=many' : ''}`),
    serverFetch<{ roles: StudioRole[] }>(`/api/v1/studios/${studioId}/roles`),
    serverFetch<{ permissions?: Permission[] }>('/api/v1/permissions').then((r) => r.permissions ?? [], (e: unknown) => { unstable_rethrow(e); return [] as Permission[]; }),
  ]);

  // A super admin is never in a business's list, so on their screen nobody is "You".
  return <UsersClient studioId={studioId} users={users ?? []} roles={roles ?? []} permissions={permissions} meId={me.role === 'super_admin' ? null : me.id} />;
}
