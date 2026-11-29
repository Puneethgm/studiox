import { unstable_rethrow } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import type { KnowledgeGap } from './actions';
import { KnowledgeBase } from './KnowledgeBase';
import { DEFAULT_INTERVAL, topicValue } from './logic';

/** An optional block: if it fails the page still renders without it (a 401 redirect must not be swallowed). */
async function soft<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (e) { unstable_rethrow(e); return null; }
}

// What the business's AI assistant knows: instructions, documents, answers to questions it couldn't answer, and its reply style.
// Staff without the `knowledge-base` permission never get here: the shell shows NoAccess (spec 37), and a 403 from the API shows it too.
// A failed business read goes to error.tsx ("Try again"), never to an empty page. The open questions and the sync status are read here
// too, but a failure of either only blanks that part (the questions tab then says so with "Try again").
export default async function KnowledgeBasePage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const me = await requireSession();
  const raw = (await searchParams).demo;
  // Demo only: ?demo=error fails the page, ?demo=gaps-error the questions list, ?demo=updating / ?demo=sync-error the status strip.
  const demo = isMockMode() && typeof raw === 'string' ? raw : '';

  // A super admin reads a business through the platform endpoint; everyone else (and the save, for all) uses the business's own.
  // Demo mode reads the business's own for all: that one holds what was saved (the platform one answers from the unedited fixtures).
  const endpoint = me.role === 'super_admin' && !isMockMode() ? `/api/v1/admin/studios/${studioId}` : `/api/v1/me/studios/${studioId}`;
  if (demo === 'error') throw new Error(`API ${endpoint}: 500`);
  const studio = await serverFetch<Studio>(endpoint);

  const q = demo === 'gaps-error' ? '&demo=gaps-error' : '';
  const [gaps, sync] = await Promise.all([
    soft(async () => (await serverFetch<{ gaps?: KnowledgeGap[] }>(`/api/v1/studios/${studioId}/knowledge-base/gaps?status=open${q}`)).gaps ?? []),
    soft(async () => {
      const r = await serverFetch<{ status?: string; updatedAt?: string | null }>(`/api/v1/studios/${studioId}/knowledge-base/sync-status${demo === 'updating' || demo === 'sync-error' ? `?demo=${demo}` : ''}`);
      return r.status ? { status: r.status, updatedAt: r.updatedAt ?? null } : null;
    }),
  ]);

  return (
    <KnowledgeBase
      studio={{
        id: studioId,
        slug: studio.slug,
        name: studio.name,
        aiOn: studio.aiAccessEnabled !== false,
        greeting: studio.greetingMessage ?? '',
        instructions: studio.knowledgeBase ?? '',
        files: (studio.knowledgeBaseFiles ?? []).map((f) => ({ name: f.name, url: f.url ?? '', text: f.text ?? '', platform: f.platform || 'all' })),
        tone: studio.replyTone ?? 'professional',
        styleProfile: studio.communicationStyleProfile ?? '',
        styleUpdatedAt: studio.styleProfileUpdatedAt,
        intervalMinutes: studio.styleRefreshIntervalMinutes ?? DEFAULT_INTERVAL,
        programStartDate: studio.programStartDate ? studio.programStartDate.slice(0, 10) : '',
      }}
      initialGaps={gaps}
      initialSync={sync}
    />
  );
}
