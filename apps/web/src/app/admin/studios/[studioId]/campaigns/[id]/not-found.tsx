'use client';

import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';

export default function CampaignNotFound() {
  const { studioId } = useParams<{ studioId: string }>();
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <EmptyState
        icon={<SearchX />}
        title="Campaign not found"
        description="It may have been deleted."
        action={<Link href={`/admin/studios/${studioId}/campaigns`} className={buttonClass('secondary', 'md')}>Back to campaigns</Link>}
      />
    </div>
  );
}
