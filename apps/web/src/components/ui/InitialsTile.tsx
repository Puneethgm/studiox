import { cn } from '@/lib/cn';
import { brandInitials } from '@/lib/color';

/** Sand tile with a business's two initials (the Businesses page's tile). 40px by default; pass a size class for smaller ones. */
export function InitialsTile({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-site-sand text-[14px] font-medium text-site-ink2', className)}>
      {brandInitials(name)}
    </span>
  );
}
