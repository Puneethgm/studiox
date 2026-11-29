'use client';

// The Scheduled, Quick replies and Tracked links tabs' data. Quick replies and tracked links are also what the composer offers.

import { useEffect } from 'react';
import type { InboxTab } from './model';
import { useQuickReplies } from './useQuickReplies';
import { useScheduled } from './useScheduled';
import { useTrackedLinks } from './useTrackedLinks';

export function useTools({ studioId, tab, refreshConversations }: { studioId: string; tab: InboxTab; refreshConversations: () => Promise<void> }) {
  const quick = useQuickReplies({ studioId });
  const links = useTrackedLinks({ studioId });
  const scheduled = useScheduled({ studioId, refreshConversations });
  const { fetchTemplates } = quick;
  const { fetchTriggerLinks } = links;
  const { fetchJobs } = scheduled;

  useEffect(() => {
    if (tab === 'scheduled') void fetchJobs();
    if (tab !== 'links') void fetchTemplates();
    if (tab !== 'quick-replies') void fetchTriggerLinks();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of tab reloads
  }, [tab]);

  return { ...quick, ...links, ...scheduled, studioId };
}
export type ToolsState = ReturnType<typeof useTools>;
