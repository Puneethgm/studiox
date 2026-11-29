import { unstable_rethrow } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import type { BirthdayTemplateData } from '../settings/actions';
import { showGlofox, type GlofoxMapping } from './logic';
import { TemplatesView } from './TemplatesView';

export const dynamic = 'force-dynamic';

/**
 * Is Glofox connected for this business? Only the platform's CRM endpoints know, and only a super admin can read them (the sidebar
 * does the same check in AppShell). null = can't tell: a business user, or the read failed.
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

/** A stored message that is only spaces is "no message": the default text. */
const clean = (s: string | undefined) => (s && s.trim() ? s : '');

// The automatic messages: two payment confirmations, the birthday message, and (for a business with Glofox) the plan mapping.
// Staff without the `templates` permission never get here: the shell shows NoAccess (spec 37), and a 403 from the API shows it too
// (error.tsx). A failed read goes to error.tsx ("Try again"), never to an empty page.
export default async function TemplatesPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const me = await requireSession();
  // Demo only: ?demo=error fails the page's load.
  if (isMockMode() && (await searchParams).demo === 'error') throw new Error(`API /api/v1/me/studios/${studioId}: 500`);

  const [studio, template, connected] = await Promise.all([
    serverFetch<Studio>(`/api/v1/me/studios/${studioId}`),
    serverFetch<Partial<BirthdayTemplateData>>(`/api/v1/me/studios/${studioId}/birthday-template`),
    me.role === 'super_admin' ? glofoxConnected(studioId) : Promise.resolve(null),
  ]);

  const glofox: GlofoxMapping = {
    trialGlofoxMembershipId: studio.trialGlofoxMembershipId ?? '',
    trialGlofoxPlanCode: studio.trialGlofoxPlanCode ?? '',
    membershipGlofoxMembershipId: studio.membershipGlofoxMembershipId ?? '',
    membershipGlofoxPlanCode: studio.membershipGlofoxPlanCode ?? '',
  };

  return (
    <TemplatesView
      initial={{
        studioId,
        studioSlug: studio.slug,
        businessName: studio.name,
        currency: studio.currency,
        businessTimezone: studio.availabilityTimezone ?? '',
        oneOff: clean(studio.trialConfirmationMessage),
        subscription: clean(studio.membershipConfirmationMessage),
        glofox,
        // The API may leave any of these out: 09:00 is its own default send time.
        birthday: {
          messageTemplate: clean(template.messageTemplate),
          imageUrl: template.imageUrl ?? '',
          sendHour: template.sendHour ?? 9,
          sendMinute: template.sendMinute ?? 0,
          timezone: template.timezone ?? '',
        },
        glofoxShown: showGlofox(connected, glofox),
      }}
    />
  );
}
