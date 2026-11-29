import { redirect, unstable_rethrow } from 'next/navigation';
import { NoAccess } from '@/components/ui/NoAccess';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import { ymdIn, zoneLabel, zoneOrUndefined } from '@/app/admin/social-planner/zone';
import { BirthdaysView } from './BirthdaysView';
import { lastPage, parsePage, parseStatus, parseView, rowsFor, timeText, type BirthdayApproval, type LeadBirthday } from './logic';

export const dynamic = 'force-dynamic';

interface BirthdayTemplate { sendHour?: number | null; sendMinute?: number | null; timezone?: string }
type Loaded<T> = { ok: true; data: T[] } | { ok: false; error: string; forbidden: boolean };

/** One list from the API: a 401 redirect passes through; a refusal (403) and any other failure come back as a value, never as an empty list. */
async function load<T>(path: string): Promise<Loaded<T>> {
  try {
    const data = await serverFetch<unknown>(path);
    return Array.isArray(data) ? { ok: true, data: data as T[] } : { ok: false, error: 'The server sent something unexpected.', forbidden: false };
  } catch (e) {
    unstable_rethrow(e);
    const message = e instanceof Error ? e.message : 'Could not load this.';
    return { ok: false, error: message, forbidden: /\b403\b/.test(message) };
  }
}
/** An optional read (the business, the send time): if it fails the page still renders without it. */
async function soft<T>(path: string): Promise<T | null> {
  try { return await serverFetch<T>(path); } catch (e) { unstable_rethrow(e); return null; }
}

const DND_LOOKUPS = 50; // the queue has no "do not disturb" flag of its own, so the customers are looked up (see the hand-back)

// Birthdays: the approval queue, the calendar and the Next 30 days list. Only what the view shown needs is read: the queue needs the
// approvals (one list, counted per status here), Calendar and Next 30 days also need the calendar. The business and its birthday
// template give the time zone ("today", dates) and the send time. Campaigns are read when the Import dialog opens, not here.
export default async function BirthdaysPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const me = await requireSession();
  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const here = `/admin/studios/${studioId}/birthdays`;
  const keep = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => e[1] !== undefined));
    for (const [k, v] of Object.entries(patch)) { if (v === null) q.delete(k); else q.set(k, v); }
    return q.size ? `${here}?${q}` : here;
  };

  const view = parseView(sp.view);
  const status = parseStatus(sp.status);
  const page = parsePage(sp.page);
  if (page === null) redirect(keep({ page: null })); // an invalid ?page= goes to page 1

  // Staff open a customer's page and Templates only with those permissions (there is no `birthdays` key in the catalog: see the hand-back).
  const staffLimited = me.role === 'studio_staff' && !!me.permissions;
  const linkable = !(staffLimited && !me.permissions!.includes('leads'));
  const templatesLinkable = !(staffLimited && !me.permissions!.includes('templates'));

  const base = `/api/v1/studios/${studioId}`;
  const demo = isMockMode() && sp.demo === 'error' ? '?demo=error' : ''; // demo only: ?demo=error fails the load
  const [studio, template, approvals, calendar] = await Promise.all([
    soft<Studio>(`/api/v1/me/studios/${studioId}`),
    soft<BirthdayTemplate>(`/api/v1/me/studios/${studioId}/birthday-template`),
    load<BirthdayApproval>(`${base}/birthday-approvals${demo}`),
    view === 'queue' ? Promise.resolve(null) : load<LeadBirthday>(`${base}/leads/birthdays-calendar${demo}`),
  ]);

  const refused = [approvals, calendar].find((r) => r && !r.ok && r.forbidden);
  if (refused && !refused.ok) return <NoAccess section="Birthdays" homeHref="/admin" details={refused.error} />;
  const failed = [approvals, calendar].find((r) => r && !r.ok);

  // "Today" and every date-only value are read in the business's time zone, never the browser's.
  const tz = zoneOrUndefined(studio?.availabilityTimezone) ?? zoneOrUndefined(template?.timezone) ?? 'UTC';
  const today = ymdIn(new Date(), tz);
  const sendTz = zoneOrUndefined(template?.timezone) ?? tz;
  const send = template ? { time: timeText(template.sendHour, template.sendMinute), zone: zoneLabel(sendTz) } : { time: null, zone: null };

  const list = approvals.ok ? approvals.data : null;

  // A page past the end goes to the last real one (page 1 = no ?page=).
  if (view === 'queue' && list && page > lastPage(rowsFor(list, status).length)) {
    const last = lastPage(rowsFor(list, status).length);
    redirect(keep({ page: last > 1 ? String(last) : null }));
  }

  // Do not disturb: the approval has no such flag, so the customers in the queue are looked up (pending and approved first). A lookup that fails just shows no chip.
  let dndLeadIds: string[] = [];
  if (view === 'queue' && list && linkable) {
    const order: Record<string, number> = { pending: 0, approved: 1 };
    const ids = [...new Set([...list].sort((a, b) => (order[a.status] ?? 2) - (order[b.status] ?? 2)).map((a) => a.leadId))].slice(0, DND_LOOKUPS);
    const leads = await Promise.all(ids.map((id) => soft<{ dndEnabled?: boolean }>(`${base}/leads/${id}`)));
    dndLeadIds = ids.filter((_, i) => leads[i]?.dndEnabled);
  }

  return (
    <BirthdaysView
      studioId={studioId}
      businessName={studio?.name ?? me.studio?.name ?? 'Your business'}
      today={today}
      view={view}
      approvals={list}
      birthdays={calendar?.ok ? calendar.data : null}
      loadError={failed && !failed.ok ? failed.error : null}
      dndLeadIds={dndLeadIds}
      linkable={linkable}
      templatesLinkable={templatesLinkable}
      send={send}
    />
  );
}
