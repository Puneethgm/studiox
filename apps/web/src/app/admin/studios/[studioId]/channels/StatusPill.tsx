import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import type { ChannelStatus } from '@/lib/types';
import { STATUS_HELP, STATUS_LABEL } from './kinds';

// Soft pills: mint connected, rose needs attention, white outline paused, grey disconnected. The tooltip is the one description.
const PILL: Record<ChannelStatus, string> = {
  active: 'bg-site-mint text-site-ink2',
  error: 'bg-site-blush text-site-ink2',
  paused: 'bg-white text-site-ink2 ring-1 ring-inset ring-site-ink/25',
  disconnected: 'bg-site-ink/[.07] text-site-ink/70',
};

export function StatusPill({ status, help = true }: { status: ChannelStatus; help?: boolean }) {
  const pill = (
    <span className={cn('inline-flex h-6 items-center whitespace-nowrap rounded-full px-3 text-[13px] font-medium', PILL[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
  return help ? <Tooltip label={STATUS_HELP[status]}>{pill}</Tooltip> : pill;
}
