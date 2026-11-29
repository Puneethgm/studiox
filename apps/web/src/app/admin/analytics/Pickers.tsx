'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, ChevronDown, LayoutGrid, Search } from 'lucide-react';
import { brandInitials } from '@/lib/color';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { analyticsHref, type Range } from './range';

// Icon-only below `sm` (the label and chevron hide), so the gap only applies from `sm` up.
const trigger = 'max-w-[46vw] gap-0 px-3 sm:max-w-none sm:gap-2 sm:px-3.5';
const panel = 'z-[60] rounded-2xl border border-[var(--border-default)] bg-white p-1.5 shadow-card-hover outline-none';
const row = 'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[15px] text-site-ink outline-none data-[selected=true]:bg-site-paper hover:bg-site-paper';

/** "All businesses" or one business, searchable (Radix Popover + cmdk). */
export function ScopePicker({ businesses, studioId, range }: { businesses: { id: string; name: string }[]; studioId?: string; range: Range }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const current = businesses.find((b) => b.id === studioId);
  const go = (id?: string) => { setOpen(false); router.push(analyticsHref(range, id)); };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          className={trigger}
          aria-label="Choose which businesses to show"
          leftIcon={current
            ? <span className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px] bg-site-butter/70 text-[12px] font-medium">{brandInitials(current.name)}</span>
            : <LayoutGrid className="h-4 w-4 shrink-0" />}
          rightIcon={<ChevronDown className="hidden h-4 w-4 shrink-0 opacity-60 sm:block" />}
        >
          <span className="hidden sm:inline">{current?.name ?? 'All businesses'}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className={cn(panel, 'w-[300px]')}>
          <Command label="Businesses">
            <div className="flex items-center gap-2 border-b border-[var(--border-default)] px-2.5 pb-1.5 pt-0.5">
              <Search className="h-4 w-4 shrink-0 text-site-ink/50" />
              <Command.Input autoFocus placeholder="Search businesses…" className="h-8 w-full bg-transparent text-[15px] text-site-ink outline-none placeholder:text-site-ink/45" />
            </div>
            <Command.List className="max-h-[300px] overflow-y-auto pt-1.5">
              <Command.Empty className="px-3 py-4 text-center text-[14px] text-site-ink/55">No business matches.</Command.Empty>
              <Command.Item value="All businesses" onSelect={() => go()} className={row}>
                <span className="grid h-6 w-6 place-items-center"><LayoutGrid className="h-4 w-4" /></span>
                <span className="flex-1">All businesses</span>
                {!studioId && <Check className="h-4 w-4" />}
              </Command.Item>
              <Command.Group heading="Businesses" className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:text-site-ink/55">
                {businesses.map((b) => (
                  <Command.Item key={b.id} value={`${b.name} ${b.id}`} onSelect={() => go(b.id)} className={row}>
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px] bg-site-butter/70 text-[12px] font-medium">{brandInitials(b.name)}</span>
                    <span className="flex-1 truncate">{b.name}</span>
                    {b.id === studioId && <Check className="h-4 w-4 shrink-0" />}
                  </Command.Item>
                ))}
              </Command.Group>
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
