'use client';

import { usePathname } from 'next/navigation';
import { Tabs } from '@/components/ui/Tabs';

type Key = 'trees' | 'follow-ups';

/** The two tabs of this section, as links (a tab is a page of its own, with its own address). */
export function DecisionTreesTabs({ studioId }: { studioId: string }) {
  const base = `/admin/studios/${studioId}/decision-trees`;
  const onFollowUps = /\/decision-trees\/follow-ups\/?$/.test(usePathname() ?? '');
  return (
    <Tabs<Key>
      size="lg"
      label="Decision trees"
      value={onFollowUps ? 'follow-ups' : 'trees'}
      items={[
        { key: 'trees', label: 'Trees', href: base },
        { key: 'follow-ups', label: 'Follow-ups', href: `${base}/follow-ups` },
      ]}
    />
  );
}
