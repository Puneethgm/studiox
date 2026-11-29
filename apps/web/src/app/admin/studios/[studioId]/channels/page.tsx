import { Share2 } from 'lucide-react';
import { serverFetch, requireSession } from '@/lib/auth';
import type { ChannelAccount, Studio } from '@/lib/types';
import { ChannelTabs } from './ChannelTabs';

interface ListResp {
  channels: ChannelAccount[];
}

export default async function ChannelsPage({
  params,
}: {
  params: Promise<{ studioId: string }>;
}) {
  const { studioId } = await params;
  const me = await requireSession();

  const studioEndpoint = me.role === 'super_admin'
    ? `/api/v1/admin/studios/${studioId}`
    : `/api/v1/me/studios/${studioId}`;

  const { channels } = await serverFetch<ListResp>(
    `/api/v1/studios/${studioId}/messaging/channels`,
  );
  const studio = await serverFetch<Studio>(studioEndpoint);

  return (
    <div className="space-y-4">
      <p className="px-2 text-sm text-[color:var(--text-secondary,#6b6862)]">
        Connect your accounts to receive messages and automate leads.
      </p>
      <ChannelTabs studioId={studioId} channels={channels} studio={studio} />
    </div>
  );
}
