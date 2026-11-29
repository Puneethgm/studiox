'use client';

import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useRef, useState, type ReactElement } from 'react';
import { cn } from '@/lib/cn';
import { fieldControl } from './fieldStyles';
import { InitialsTile } from './InitialsTile';

/** `tile: false` drops the initials tile (for an "All …" option). `hint` is a second, grey line (a phone number, say). */
export interface ComboItem { id: string; label: string; tile?: boolean; hint?: string }

const ROW = 44;      // px per option
const VIEW = 260;    // px of list visible
const VIRTUAL_ABOVE = 200;

/**
 * Popover + cmdk combobox with an initials tile per option. Above 200 options the list is windowed: cmdk's own
 * filtering is switched off, we filter here and only render the rows in view (so 5,000 businesses stay instant).
 * `size="field"` is the 48px form field; `size="toolbar"` is the 40px field-style control for filter bars.
 * `onQueryChange` turns it into a server search: the caller owns the filtering, so `items` are shown as given (no local filter, no
 * windowing) and every keystroke is reported; `emptyText` is what an empty list says ("Searching…", "No matching leads").
 * Keep the picked item in `items` so the trigger can still show it after the query changes.
 * `trigger` replaces the button (a small pill in a header, say); `width` then sets the list's width, and `align` which edge
 * of the trigger it lines up with (the right one by default). `below` keeps the list under the trigger, shorter if need be.
 */
export function Combobox({ items, value, onChange, label, id, className, placeholder = 'Choose', searchPlaceholder = 'Search', size = 'field', disabled, onQueryChange, emptyText, trigger, width, align, below }: {
  items: ComboItem[]; value: string | null; onChange: (id: string) => void; label: string; id?: string; className?: string;
  placeholder?: string; searchPlaceholder?: string; size?: 'field' | 'toolbar'; disabled?: boolean;
  onQueryChange?: (query: string) => void; emptyText?: string; trigger?: ReactElement; width?: number; align?: 'start' | 'end'; below?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [top, setTop] = useState(0);
  const [active, setActive] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const cur = items.find((i) => i.id === value);
  const remote = !!onQueryChange;
  const big = !remote && items.length > VIRTUAL_ABOVE;
  const manual = big || remote; // we own the query text, so cmdk's own filtering is off
  const list = big && query ? items.filter((i) => i.label.toLowerCase().includes(query.trim().toLowerCase())) : items;
  const start = big ? Math.max(0, Math.floor(top / ROW) - 6) : 0;
  const shown = big ? list.slice(start, start + Math.ceil(VIEW / ROW) + 13) : list;

  const pick = (i: ComboItem) => { onChange(i.id); setOpen(false); };
  // Windowed lists can't rely on cmdk moving through DOM rows that aren't rendered, so arrows move the active id here.
  function onKeyDown(e: React.KeyboardEvent) {
    if (!big || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || list.length === 0) return;
    e.preventDefault();
    const at = Math.max(0, list.findIndex((i) => i.id === active));
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : Math.min(list.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
    setActive(list[next]!.id);
    const el = listRef.current;
    if (el) {
      if (next * ROW < el.scrollTop) el.scrollTop = next * ROW;
      else if ((next + 1) * ROW > el.scrollTop + VIEW - 12) el.scrollTop = (next + 1) * ROW - VIEW + 12;
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) { setQuery(''); setTop(0); setActive(value ?? items[0]?.id ?? ''); onQueryChange?.(''); } }}>
      <Popover.Trigger asChild>
        {trigger ?? <button
          type="button" id={id} role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-label={label} disabled={disabled}
          className={size === 'toolbar'
            ? cn(fieldControl('md'), 'flex w-auto min-w-[188px] items-center gap-2 px-3 text-left font-medium', className)
            : cn('flex h-12 w-full items-center gap-3 rounded-[14px] border border-[var(--border-default)] bg-white px-2.5 text-left text-[15px] text-site-ink2 transition-colors hover:border-zinc-300 focus-visible:border-site-ink2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-site-ink2/[.06] disabled:opacity-60', className)}
        >
          {cur
            ? <>
                {cur.tile !== false && <InitialsTile name={cur.label} className={size === 'toolbar' ? 'h-6 w-6 rounded-[7px] text-[12px]' : 'h-8 w-8 text-[12px]'} />}
                <span className="min-w-0 flex-1 truncate font-medium">{cur.label}{cur.hint && <span className="ml-2 font-normal text-site-ink/55">{cur.hint}</span>}</span>
              </>
            : <span className="flex-1 pl-1 text-zinc-400">{placeholder}</span>}
          <ChevronDown className="mr-0.5 h-4 w-4 shrink-0 text-site-ink/50" aria-hidden="true" />
        </button>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align ?? (trigger ? 'end' : 'start')} side="bottom" avoidCollisions={!below} sideOffset={6} collisionPadding={12} style={width ? { width } : undefined} className="z-[140] w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-[14px] border border-site-ink/[0.07] bg-white shadow-card-hover">
          <Command label={label} shouldFilter={!manual} {...(big ? { value: active, onValueChange: setActive } : {})} onKeyDown={onKeyDown}>
            <div className="flex items-center gap-2 border-b border-site-ink/[0.07] px-3">
              <Search className="h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />
              <Command.Input placeholder={searchPlaceholder} className="h-10 w-full bg-transparent text-[14px] outline-none placeholder:text-zinc-400" {...(manual ? { value: query, onValueChange: (v: string) => { setQuery(v); setTop(0); if (listRef.current) listRef.current.scrollTop = 0; onQueryChange?.(v); } } : {})} />
            </div>
            <Command.List ref={listRef} onScroll={big ? (e) => setTop(e.currentTarget.scrollTop) : undefined} className={cn('overflow-y-auto p-1.5', below ? 'max-h-[max(96px,min(260px,calc(var(--radix-popover-content-available-height)-48px)))]' : 'max-h-[260px]')}>
              <Command.Empty className="px-3 py-6 text-center text-[14px] text-site-ink/55">{emptyText ?? 'No matches'}</Command.Empty>
              <div style={big ? { height: list.length * ROW, position: 'relative' } : undefined}>
                {shown.map((i, k) => (
                  <Command.Item
                    key={i.id} value={manual ? i.id : i.label} onSelect={() => pick(i)}
                    style={big ? { position: 'absolute', top: (start + k) * ROW, left: 0, right: 0, height: ROW } : undefined}
                    className="flex h-11 cursor-pointer items-center gap-3 rounded-[10px] px-2 text-[14px] text-site-ink2 aria-selected:bg-site-ink/[0.05]"
                  >
                    {i.tile !== false && <InitialsTile name={i.label} className="h-7 w-7 rounded-[8px] text-[12px]" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{i.label}</span>
                      {i.hint && <span className="block truncate text-[12px] leading-4 text-site-ink/55">{i.hint}</span>}
                    </span>
                    {i.id === value && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </Command.Item>
                ))}
              </div>
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
