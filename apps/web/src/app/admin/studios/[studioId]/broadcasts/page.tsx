import { redirect } from 'next/navigation';

// Broadcasts lives as a tab inside Inbox (see .../inbox/InboxLive.tsx), not its own page — this route
// exists only because the sidebar nav (lib/businessNav.ts) links to /broadcasts as a top-level segment.
export default async function BroadcastsRedirect({
  params,
}: {
  params: Promise<{ studioId: string }>;
}) {
  const { studioId } = await params;
  redirect(`/admin/studios/${studioId}/inbox?tab=broadcasts`);
}
