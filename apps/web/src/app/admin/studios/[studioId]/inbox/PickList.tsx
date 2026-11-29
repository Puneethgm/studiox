'use client';

// The searchable "pick one to insert" popover: quick replies and tracked links, in the composer and the Schedule sheet.

import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { useRef, useState } from 'react';

export function PickList({ label, search, empty, items, onPick, trigger, after, side = 'top', align = 'start' }: {
  label: string; search: string; empty: string; items: { id: string; label: string; sub: string }[]; onPick: (id: string) => void;
  trigger: React.ReactElement;
  /** Where focus goes after a pick. */
  after: React.RefObject<HTMLTextAreaElement | null>;
  side?: 'top' | 'bottom';
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const picked = useRef(false);
  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) picked.current = false; }}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side={side} align={align} sideOffset={8} collisionPadding={12} className="z-[140] w-[320px] max-w-[calc(100vw-24px)] overflow-hidden rounded-[14px] border border-site-ink/[0.07] bg-white shadow-card-hover"
          onCloseAutoFocus={(e) => { if (picked.current) { e.preventDefault(); after.current?.focus(); } }}>
          <Command label={label}>
            <div className="flex items-center gap-2 border-b border-site-ink/[0.07] px-3">
              <Search className="h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />
              <Command.Input placeholder={search} className="h-10 w-full bg-transparent text-[14px] outline-none placeholder:text-zinc-400" />
            </div>
            <Command.List className="max-h-[240px] overflow-y-auto p-1.5">
              <Command.Empty className="px-3 py-6 text-center text-[14px] text-site-ink/55">{empty}</Command.Empty>
              {items.map((i) => (
                <Command.Item key={i.id} value={`${i.label} ${i.sub} ${i.id}`} onSelect={() => { picked.current = true; setOpen(false); onPick(i.id); }}
                  className="cursor-pointer rounded-[10px] px-2.5 py-2 aria-selected:bg-site-ink/[0.05]">
                  <span className="block truncate text-[14px] font-medium leading-[18px] text-site-ink2">{i.label}</span>
                  <span className="block truncate text-[13px] leading-4 text-site-ink/55">{i.sub}</span>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
