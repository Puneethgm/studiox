import { redirect, unstable_rethrow } from 'next/navigation';
import { NoAccess } from '@/components/ui/NoAccess';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Lead } from '@/lib/types';
import { AttendanceView, type AttendanceState } from './AttendanceView';
import { LEAD_SCAN_MAX, MAX_CLIENT, PAGE_SIZE, applyView, collect, lastPage, parsePage, parseView, statusOf, withPage, type AttendanceResp } from './data';

/**
 * Is Glofox connected for this business, as the platform's CRM endpoints see it? Only a super admin can read them (same check
 * the sidebar uses). null = can't tell (the read failed). A business user's answer comes from their own record instead.
 */
async function glofoxConnected(studioId: string): Promise<boolean | null> {
  try {
    const [c, p] = await Promise.all([
      serverFetch<{ connected?: boolean; connection?: { crmProviderId?: string } }>(`/api/v1/admin/studios/${studioId}/crm-connections`),
      serverFetch<{ providers?: { id: string; name: string }[] }>('/api/v1/admin/crm-providers').catch((e: unknown) => { unstable_rethrow(e); return null; }),
    ]);
    if (!c.connected) return false;
    const id = c.connection?.crmProviderId;
    return /glofox/i.test(p?.providers?.find((x) => x.id === id)?.name ?? id ?? '');
  } catch (e) {
    unstable_rethrow(e); // a 401 redirect to /login must not be swallowed
    return null;
  }
}

/**
 * Glofox member id → lead id, for the customers that have a lead. The leads API has no `glofoxMemberId` filter, so this reads the
 * business's leads a hundred at a time (up to LEAD_SCAN_MAX) and matches here. If it fails the customers just don't link.
 * ponytail: backend need: a `glofoxMemberId` filter on the leads list, or a `leadId` on each attendance row; then this goes away.
 */
async function leadsByGlofoxId(studioId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const get = (offset: number) => serverFetch<{ leads?: Pick<Lead, 'id' | 'glofoxMemberId'>[]; total?: number }>(`/api/v1/studios/${studioId}/leads?limit=100&offset=${offset}`);
  try {
    const first = await get(0);
    const offsets = Array.from({ length: Math.max(0, Math.ceil(Math.min(first.total ?? 0, LEAD_SCAN_MAX) / 100) - 1) }, (_, i) => (i + 1) * 100);
    const pages = [first, ...(await Promise.all(offsets.map(get)))];
    for (const l of pages.flatMap((r) => r.leads ?? [])) if (l.glofoxMemberId && !out.has(l.glofoxMemberId)) out.set(l.glofoxMemberId, l.id);
  } catch (e) {
    unstable_rethrow(e);
  }
  return out;
}

export default async function AttendancePage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const me = await requireSession();
  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const here = `/admin/studios/${studioId}/attendance`;
  const page = parsePage(sp.page);
  if (page === null) redirect(`${here}${withPage(sp, 1)}`); // an invalid ?page= goes to page 1
  const isAdmin = me.role === 'super_admin';
  const show = (state: AttendanceState) => <AttendanceView studioId={studioId} isAdmin={isAdmin} state={state} />;

  // A business user: the backend's flag on their own record when it sends one (not yet: BACKEND-NEEDS.md §2.1), else unknown.
  const connected = isAdmin ? await glofoxConnected(studioId) : me.studioId === studioId ? me.studio?.glofoxConnected ?? null : null;
  if (connected === false) return show({ kind: 'not-connected' });

  // Demo only: ?demo=error fails the load, ?demo=unsynced is "connected, no sync yet", ?demo=paged pretends the browser may hold 20 customers.
  const demo = isMockMode() && (sp.demo === 'error' || sp.demo === 'unsynced') ? `&demo=${sp.demo}` : '';
  const max = isMockMode() && sp.demo === 'paged' ? 20 : MAX_CLIENT;
  const get = (limit: number, offset: number) => serverFetch<AttendanceResp>(`/api/v1/studios/${studioId}/glofox/attendance?limit=${limit}&offset=${offset}${demo}`);
  // Staff without the Leads permission can't open a lead, so their customers don't link.
  const linkable = !(me.role === 'studio_staff' && me.permissions && !me.permissions.includes('leads'));

  let first: AttendanceResp, byGlofoxId: Map<string, string>;
  try {
    [first, byGlofoxId] = await Promise.all([get(PAGE_SIZE, 0), linkable ? leadsByGlofoxId(studioId) : Promise.resolve(new Map<string, string>())]);
  } catch (e) {
    unstable_rethrow(e);
    const status = statusOf(e);
    if (status === 403) return <NoAccess section="Attendance" homeHref="/admin" details={e instanceof Error ? e.message : undefined} />;
    // A business user can't read the CRM connection, so a 404 from the attendance call is the only sign of "no Glofox here" (unverified: see the hand-back).
    if (status === 404 && connected !== true) return show({ kind: 'not-connected' });
    return show({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load attendance.' });
  }

  // The API only takes limit/offset. Up to `max` customers: load them all and search/filter/sort in the browser. Above that: this page's 50 only.
  const total = first.total ?? first.members?.length ?? 0;
  const mode = total > max ? 'paged' : 'all';
  let members = first.members ?? [];
  try {
    if (mode === 'all') members = await collect(get, members, total, max);
    else if (page > 1) members = (await get(PAGE_SIZE, (page - 1) * PAGE_SIZE)).members ?? [];
  } catch (e) {
    unstable_rethrow(e);
    return show({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load attendance.' });
  }

  const threshold = first.qualifyingThreshold ?? 0;
  // A page past the end (of the filtered list, in the browser mode) goes to the last real one (page 1 = no ?page=).
  const last = lastPage(mode === 'all' ? applyView(members, parseView(sp), threshold).length : total);
  if (page > last) redirect(`${here}${withPage(sp, last)}`);

  const leads: Record<string, string> = {};
  for (const m of members) { const id = byGlofoxId.get(m.glofoxUserId); if (id) leads[m.glofoxUserId] = id; }

  return show({
    kind: 'ready', members, total, threshold, regularCount: first.qualifyingCount ?? 0, lastSyncedAt: first.lastSyncedAt ?? null, mode, leads, connectionKnown: connected === true,
  });
}
