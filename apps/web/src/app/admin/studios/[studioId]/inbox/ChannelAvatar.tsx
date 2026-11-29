// A sand initials circle with the channel's official logo on its corner ("?" when there's no name to make initials from).
import { KindLogo } from '@/app/admin/studios/[studioId]/channels/KindLogo';
import { brandInitials } from '@/lib/color';
import { cn } from '@/lib/cn';
import type { ChannelKind } from '@/lib/types';
import { channelLabel, isUnknown } from './logic';

export function ChannelAvatar({ name, kind, className }: { name: string; kind: ChannelKind; className?: string }) {
  return (
    <span className={cn('relative inline-block shrink-0', className)}>
      <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-full bg-site-sand text-[14px] font-medium text-site-ink2">
        {isUnknown(name) ? '?' : brandInitials(name.replace(/^@/, ''))}
      </span>
      <span className="absolute -bottom-0.5 -right-1 grid h-4 w-4 place-items-center rounded-full bg-white" title={channelLabel(kind)}>
        <KindLogo kind={kind} size={13} />
      </span>
    </span>
  );
}
