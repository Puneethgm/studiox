'use client';

import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';

export default function TreeNotFound() {
  const { studioId } = useParams<{ studioId: string }>();
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <EmptyState
        icon={<SearchX />}
        title="Tree not found"
        description="It may have been deleted."
        action={<Link href={`/admin/studios/${studioId}/decision-trees`} className={buttonClass('secondary', 'md')}>Back to decision trees</Link>}
      />
    </div>
  );
}
