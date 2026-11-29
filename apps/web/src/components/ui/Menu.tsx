'use client';

import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { IconButton } from './IconButton';

export type MenuItem =
  | { key: string; separator: true }
  /** A row that opens a second list in place ("Move to" ▸), with a row at the top to go back. */
  | { key: string; label: string; icon?: ReactNode; sub: MenuItem[] }
  | { key: string; label: string; icon?: ReactNode; /** A grey second line under the label. */ hint?: string; onSelect?: () => void; href?: string; newTab?: boolean; tone?: 'default' | 'danger'; disabled?: boolean; /** Native tooltip, also on a disabled item: say why it can't be used. */ title?: string; /** Set (true or false) on every option when the menu is a picker: the chosen one gets a tick. */ checked?: boolean };

const ITEM = 'flex h-10 w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[14px] outline-none transition-colors disabled:opacity-40 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0';

/**
 * The one "⋯" menu: a button that opens a list of actions. Arrow keys / Home / End move, Esc closes, the first
 * item takes focus on open. An item is an action (`onSelect`) or a link (`href`, `newTab`). `tone: 'danger'` = red.
 * Give items `checked` to use it as a picker (a filter with logos, say).
 */
export function Menu({ items, label, trigger, align = 'end', className, heading }: { items: MenuItem[]; label: string; trigger?: ReactNode; align?: 'start' | 'end'; className?: string; /** A small grey title above the items ("Add a step"). */ heading?: string }) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const [subKey, setSubKey] = useState<string | null>(null);
  const parent = items.find((i): i is Extract<MenuItem, { sub: MenuItem[] }> => 'sub' in i && i.key === subKey);
  useEffect(() => { if (!open) setSubKey(null); }, [open]);
  // Going into or out of a sub-list: focus its first row.
  useEffect(() => { if (open) list.current?.querySelector<HTMLElement>('[role^=menuitem]:not([aria-disabled=true])')?.focus(); }, [subKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not([aria-disabled=true])') ?? [])];

  function onKeyDown(e: React.KeyboardEvent) {
    const els = rows();
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || els.length === 0) return;
    e.preventDefault();
    const at = els.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? els.length - 1 : e.key === 'ArrowDown' ? (at + 1) % els.length : (at - 1 + els.length) % els.length;
    els[next]!.focus();
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        {trigger ?? <IconButton size="md" label={label} className={className}><MoreHorizontal /></IconButton>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align={align} sideOffset={6} collisionPadding={12} role="menu" aria-label={label}
          onOpenAutoFocus={(e) => { e.preventDefault(); rows()[0]?.focus(); }}
          onKeyDown={onKeyDown}
          className="z-[140] w-60 rounded-[14px] border border-site-ink/[0.07] bg-white p-1.5 shadow-card-hover outline-none"
        >
          {heading && !parent && <p aria-hidden="true" className="px-3 pb-1 pt-1.5 text-[12px] text-site-ink/55">{heading}</p>}
          <div ref={list}>
            {parent && (
              <button type="button" role="menuitem" onClick={() => setSubKey(null)} className={cn(ITEM, 'font-medium text-site-ink2 hover:bg-site-ink/[0.05] focus-visible:bg-site-ink/[0.05]')}>
                <ChevronLeft aria-hidden="true" />{parent.label}
              </button>
            )}
            {(parent?.sub ?? items).map((it) => {
              if ('separator' in it) return <div key={it.key} role="separator" className="my-1 h-px bg-site-ink/[0.07]" />;
              if ('sub' in it) return (
                <button key={it.key} type="button" role="menuitem" aria-haspopup="menu" onClick={() => setSubKey(it.key)} className={cn(ITEM, 'text-site-ink2 hover:bg-site-ink/[0.05] focus-visible:bg-site-ink/[0.05]')}>
                  {it.icon}<span className="min-w-0 flex-1 truncate">{it.label}</span><ChevronRight aria-hidden="true" className="text-site-ink/50" />
                </button>
              );
              const cls = cn(ITEM, it.hint && 'h-auto min-h-12 py-1.5', it.tone === 'danger' ? 'text-red-600 hover:bg-red-50 focus-visible:bg-red-50' : 'text-site-ink2 hover:bg-site-ink/[0.05] focus-visible:bg-site-ink/[0.05]');
              const content = <>{it.icon}<span className="min-w-0 flex-1"><span className="block truncate">{it.label}</span>{it.hint && <span className="block truncate text-[12px] leading-4 text-site-ink/55">{it.hint}</span>}</span>{it.checked && <Check aria-hidden="true" />}</>;
              const done = () => { setOpen(false); it.onSelect?.(); };
              return it.href ? (
                it.newTab
                  ? <a key={it.key} role="menuitem" href={it.href} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className={cls}>{content}</a>
                  : <Link key={it.key} role="menuitem" href={it.href} onClick={() => setOpen(false)} className={cls}>{content}</Link>
              ) : (
                <button key={it.key} type="button" role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked} aria-disabled={it.disabled || undefined} disabled={it.disabled} title={it.title} onClick={done} className={cls}>{content}</button>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
