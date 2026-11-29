import { redirect, unstable_rethrow } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import { InboxLive } from './InboxLive';
import { legacyInboxQuery, listPath, parseInboxParams } from './logic';
import type { InboxConversation } from './model';

export default async function InboxPage({ params, searchParams }: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { studioId } = await params;
  const query = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? v[0]! : v]])));
  // The old tab names (the escalation email, bookmarks) go to their new addresses, keeping the rest of the link.
  const moved = legacyInboxQuery(query);
  if (moved !== null) redirect(`/admin/studios/${studioId}/inbox?${moved}`);

  const me = await requireSession();
  const view = parseInboxParams((k) => query.get(k));
  const [list, studio] = await Promise.all([
    // A refusal goes to the business's "no access" screen; any other failure leaves the page to show "Couldn't load" itself.
    serverFetch<{ conversations?: InboxConversation[]; total?: number }>(listPath(`/api/v1/studios/${studioId}/messaging`, view, view.q)).catch((e: unknown) => {
      unstable_rethrow(e);
      if (e instanceof Error && /\b403\b/.test(e.message)) throw e;
      return null;
    }),
    serverFetch<Studio>(me.role === 'super_admin' ? `/api/v1/admin/studios/${studioId}` : `/api/v1/me/studios/${studioId}`),
  ]);
  const name = me.username || me.email.split('@')[0] || '';

  return (
    <div className="h-full">
      <InboxLive studioId={studioId} studio={studio} me={{ id: me.id, name: name.charAt(0).toUpperCase() + name.slice(1) }}
        initial={{ conversations: list?.conversations ?? [], total: list?.total ?? 0 }} />
    </div>
  );
}
