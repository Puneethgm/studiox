import { unstable_rethrow } from 'next/navigation';
import { serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { FollowupStep, MessageTemplate } from '@/lib/types';
import { FollowupsEditor } from './FollowupsEditor';

// The Follow-ups tab. Staff without the `decision-trees` permission never get here: the shell shows NoAccess instead of the page
// (spec 37), and a 403 from the API shows it too (the group's error.tsx). The steps failing to load throws to error.tsx ("Try again"),
// never an empty list; the templates are optional: without them the editor still works and template mode says why it can't help.
// Demo only: ?demo=error fails the page, ?demo=templates-error fails just the templates.
export default async function FollowUpsPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const raw = (await searchParams).demo;
  const demo = isMockMode() && typeof raw === 'string' ? raw : '';
  const base = `/api/v1/studios/${studioId}`;
  if (demo === 'error') throw new Error(`API ${base}/messaging/followup-steps: 500`);

  const [steps, templates] = await Promise.all([
    serverFetch<{ steps?: FollowupStep[] | null }>(`${base}/messaging/followup-steps`),
    serverFetch<{ templates?: MessageTemplate[] | null }>(`${base}/messaging/templates${demo === 'templates-error' ? '?demo=templates-error' : ''}`).catch((e: unknown) => {
      unstable_rethrow(e); // a 401 redirect to /login must not be swallowed
      return null;
    }),
  ]);

  return (
    <div className="space-y-5">
      <p className="px-2 text-[14px] leading-5 text-site-ink/70">Messages sent automatically when a new lead doesn’t reply to your greeting.</p>
      <FollowupsEditor
        studioId={studioId}
        initialSteps={Array.isArray(steps?.steps) ? steps.steps : []}
        templates={Array.isArray(templates?.templates) ? templates.templates : []}
        templatesError={!templates}
      />
    </div>
  );
}
