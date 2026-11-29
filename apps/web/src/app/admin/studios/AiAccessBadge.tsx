'use client';

import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';
import { useAiAccess } from '@/lib/useAiAccess';

/** The AI On / Off pill in the Businesses table. Reads the shared AI-access state, so it follows Settings → AI access. */
export function AiAccessBadge({ studioId, serverEnabled }: { studioId: string; serverEnabled: boolean }) {
  const on = useAiAccess(studioId, serverEnabled);
  return (
    <Badge tone={on ? 'success' : 'neutral'}>
      <span className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-emerald-600' : 'bg-zinc-400')} />{on ? 'On' : 'Off'}
    </Badge>
  );
}
