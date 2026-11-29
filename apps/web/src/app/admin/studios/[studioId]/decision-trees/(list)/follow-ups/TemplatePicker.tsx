'use client';

// A select of saved templates that shows each one's channels as small logos (a native <select> can't hold images). The look follows the
// shared Combobox: a field-style button that opens a searchable list. Logos come from the Channels page's own helpers.
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';
import { KindLogo } from '@/app/admin/studios/[studioId]/channels/KindLogo';
import { KIND_NAME } from '@/app/admin/studios/[studioId]/channels/kinds';
import { fieldControl } from '@/components/ui/fieldStyles';
import { cn } from '@/lib/cn';
import type { ChannelKind, MessageTemplate } from '@/lib/types';

/** The kinds a template is for, one per brand (WhatsApp Web and WhatsApp Business show one logo). No kinds = every channel. */
export function brandKinds(kinds: string[] | null | undefined): ChannelKind[] {
  const seen = new Set<string>();
  return (kinds ?? []).filter((k): k is ChannelKind => {
    if (!(k in KIND_NAME) || seen.has(KIND_NAME[k as ChannelKind])) return false;
    seen.add(KIND_NAME[k as ChannelKind]);
    return true;
  });
}

export function ChannelLogos({ kinds, className }: { kinds: string[] | null | undefined; className?: string }) {
  const list = brandKinds(kinds);
  if (list.length === 0) return <span className={cn('whitespace-nowrap text-[13px] text-site-ink/55', className)}>All channels</span>;
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      {list.map((k) => <span key={k} title={KIND_NAME[k]} className="inline-flex"><KindLogo kind={k} /></span>)}
      <span className="sr-only">{list.map((k) => KIND_NAME[k]).join(', ')}</span>
    </span>
  );
}

export function TemplatePicker({ templates, value, onChange, id, invalid, describedBy, label }: {
  templates: MessageTemplate[]; value: string | null; onChange: (id: string) => void;
  id?: string; invalid?: boolean; describedBy?: string; label: string;
}) {
  const [open, setOpen] = useState(false);
  const cur = templates.find((t) => t.id === value);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button" id={id} role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy}
          className={cn(fieldControl('md', invalid), 'flex items-center gap-3 px-3.5 text-left')}
        >
          {cur
            ? <><span className="min-w-0 flex-1 truncate text-[15px] font-medium">{cur.name}</span><ChannelLogos kinds={cur.channelKinds} /></>
            : <span className="flex-1 text-[15px] text-zinc-400">{value ? 'Template not found' : 'Choose a template'}</span>}
          <ChevronDown className="h-4 w-4 shrink-0 text-site-ink/50" aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-[140] w-[var(--radix-popover-trigger-width)] min-w-[260px] overflow-hidden rounded-[14px] border border-site-ink/[0.07] bg-white shadow-card-hover">
          <Command label={label}>
            <div className="flex items-center gap-2 border-b border-site-ink/[0.07] px-3">
              <Search className="h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />
              <Command.Input placeholder="Search templates" className="h-10 w-full bg-transparent text-[14px] outline-none placeholder:text-zinc-400" />
            </div>
            <Command.List className="max-h-[260px] overflow-y-auto p-1.5">
              <Command.Empty className="px-3 py-6 text-center text-[13px] text-site-ink/55">No templates match.</Command.Empty>
              {templates.map((t) => (
                <Command.Item
                  key={t.id} value={t.id} keywords={[t.name]} onSelect={() => { onChange(t.id); setOpen(false); }}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-1.5 text-[15px] text-site-ink2 aria-selected:bg-site-ink/[0.05]"
                >
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  <ChannelLogos kinds={t.channelKinds} />
                  {t.id === value && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
