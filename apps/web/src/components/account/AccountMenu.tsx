'use client';

// The profile row at the bottom of the sidebar (screen 49) and the account menu it opens (screen 50). Above the row when the
// sidebar is wide; to the right of the avatar, growing upward, when it is collapsed; a bottom sheet inside the phone drawer.
//
// The app is white only, so there is no Appearance row.
//
// ponytail: Radix DropdownMenu isn't installed, so the menu is built on
// Radix Popover with its own keys: arrows, Home and End move, Enter and Space choose, Escape closes back to the row, Tab
// closes and moves on. No type-ahead. Swap in DropdownMenu if it's added.

import * as Popover from '@radix-ui/react-popover';
import { ChevronsUpDown, KeyRound, Loader2, LogOut, Settings, ShieldCheck, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { OneLine } from '@/components/OneLine';
import { Sheet } from '@/components/ui/Sheet';
import { Tooltip } from '@/components/ui/Tooltip';
import { forgetSessionCount, getAccountIdentity, sessionCount, type AccountIdentity } from '@/lib/account';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Me, Role } from '@/lib/types';

const GREY = 'text-[#6B6862] dark:text-zinc-400';
const HAIRLINE = 'border-[#ECE8E2] dark:border-[var(--border-default)] [.glass.dark_&]:border-white/10';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-site-ink2 dark:focus-visible:ring-white';
const PANEL = 'rounded-[12px] border border-[#ECE8E2] bg-white shadow-[0_2px_6px_rgba(18,19,24,.06),0_14px_36px_-10px_rgba(18,19,24,.22)] outline-none dark:border-white/10 dark:bg-zinc-900';

/** How the menu was opened: from the keyboard its first (or last) row takes focus; from a pointer the menu itself does. */
type Opened = 'pointer' | 'first' | 'last';

const itemsIn = (root: HTMLElement | null) => Array.from(root?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);

/** Arrow, Home and End keys move round a list of menu items; Space chooses, as in any menu. True = handled. */
function moveFocus(e: KeyboardEvent, root: HTMLElement | null): boolean {
  const items = itemsIn(root);
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (e.key === ' ' && at >= 0) { e.preventDefault(); items[at]!.click(); return true; }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !items.length) return false;
  e.preventDefault();
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
    : e.key === 'ArrowDown' ? (at + 1) % items.length : at <= 0 ? items.length - 1 : at - 1;
  items[next]!.focus();
  return true;
}

export function ProfileRow({ me, collapsed, drawer }: { me: Me; collapsed: boolean; drawer?: boolean }) {
  const who = getAccountIdentity(me);
  const router = useRouter();
  const pathname = usePathname();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [devices, setDevices] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const opened = useRef<Opened>('pointer');
  /** Whether closing should put focus back on the row: yes for Escape and the row itself, no for a click elsewhere. */
  const giveFocusBack = useRef(false);

  // The Active sessions page can end sessions, so a count kept from before it is stale. Going anywhere closes the menu.
  useEffect(() => { if (pathname.endsWith('/account/sessions')) forgetSessionCount(); setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void sessionCount(me.id).then((n) => { if (live) setDevices(n); });
    return () => { live = false; };
  }, [open, me.id]);

  const show = (how: Opened) => { opened.current = how; giveFocusBack.current = false; setOpen(true); };
  const close = (focusRow: boolean) => {
    if (leaving) return; // "Signing out…" stays on screen until the sign-in page
    giveFocusBack.current = focusRow;
    setOpen(false);
  };

  async function signOut() {
    if (leaving) return;
    setLeaving(true);
    try {
      await api('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Whatever happened, the sign-in page is where this ends.
    }
    forgetSessionCount();
    router.push('/login');
    router.refresh();
  }

  const avatar = (
    <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-site-sand text-[14px] font-medium text-site-ink2 dark:bg-white dark:text-zinc-900">{who.initial}</span>
  );
  const triggerProps = {
    ref: trigger,
    type: 'button' as const,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    suppressHydrationWarning: true,
    // A click made by Enter or Space has no pointer detail.
    onClick: (e: React.MouseEvent) => (open ? close(false) : show(e.detail === 0 ? 'first' : 'pointer')),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      show(e.key === 'ArrowUp' ? 'last' : 'first');
    },
  };
  const button = collapsed ? (
    <button {...triggerProps} aria-label="Account menu" className={cn('rounded-full', FOCUS)}>{avatar}</button>
  ) : (
    <button {...triggerProps} className={cn('flex h-full w-full items-center gap-2.5 pl-[14px] pr-4 text-left transition-colors hover:bg-site-ink/[0.04] aria-expanded:bg-site-ink/[0.04] focus-visible:ring-inset dark:hover:bg-white/5 dark:aria-expanded:bg-white/5', FOCUS)}>
      {avatar}
      <span className="min-w-0 flex-1">
        <OneLine text={who.name} className="text-[14px] font-medium leading-[18px]" />
        <OneLine text={who.roleLabel} className={cn('text-[13px] leading-4', GREY)} />
      </span>
      <ChevronsUpDown aria-hidden="true" className={cn('h-4 w-4 shrink-0', GREY)} />
    </button>
  );

  const panel = (
    <Menu
      id={menuId} who={who} role={me.role} sheet={!!drawer} opened={opened} devices={devices} leaving={leaving}
      onClose={close} onSignOut={() => void signOut()}
      onTab={() => { trigger.current?.focus(); close(false); }} // from the row, the browser's own Tab then moves on
    />
  );

  return (
    <div className={cn('shrink-0 border-t', HAIRLINE)}>
      <div className={cn('flex h-14 items-center', collapsed && 'justify-center')}>
        {drawer ? button : (
          <Popover.Root open={open} onOpenChange={(next) => { if (!next && !leaving) setOpen(false); }}>
            <Popover.Anchor asChild>
              <div ref={anchor} className={collapsed ? 'flex' : 'flex h-full w-full'}>
                {collapsed ? <Tooltip label={<>{who.name}<br />{who.roleLabel}</>} side="right" delay={300} disabled={open}>{button}</Tooltip> : button}
              </div>
            </Popover.Anchor>
            <Popover.Portal>
              {/* z-[111]: above the phone drawer and the page's own layers. */}
              <Popover.Content
                role="presentation"
                side={collapsed ? 'right' : 'top'} align={collapsed ? 'end' : 'start'} sideOffset={8} avoidCollisions collisionPadding={8}
                className={cn(PANEL, 'z-[111] max-h-[var(--radix-popover-content-available-height)] w-72 overflow-y-auto')}
                onOpenAutoFocus={(e) => e.preventDefault()} // the menu places its own focus
                onCloseAutoFocus={(e) => { e.preventDefault(); if (giveFocusBack.current) trigger.current?.focus(); }}
                onEscapeKeyDown={(e) => { if (leaving) e.preventDefault(); else giveFocusBack.current = true; }}
                // The row opens and closes the menu itself, so a press on it isn't "outside".
                onInteractOutside={(e) => { if (leaving || anchor.current?.contains(e.target as Node)) e.preventDefault(); }}
              >
                {panel}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
      </div>
      {drawer && (
        <Sheet bare side="bottom" title="Account" open={open} onClose={() => { close(false); }}>
          <div className="px-4 py-2 pb-[max(8px,env(safe-area-inset-bottom))]">{panel}</div>
          <button type="button" onClick={() => close(false)} className="sr-only focus:not-sr-only focus:mx-4 focus:mb-3 focus:rounded-[8px] focus:px-3 focus:py-2 focus:text-[14px]">Close</button>
        </Sheet>
      )}
    </div>
  );
}

function Menu({ id, who, role, sheet, opened, devices, leaving, onClose, onSignOut, onTab }: {
  id: string; who: AccountIdentity; role: Role; sheet: boolean; opened: React.RefObject<Opened>;
  devices: number | null; leaving: boolean;
  onClose: (focusRow: boolean) => void; onSignOut: () => void; onTab: () => void;
}) {
  const whoId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const row = cn(
    'flex w-full cursor-pointer items-center gap-3 rounded-[8px] px-3 text-left text-[14px] font-medium text-site-ink2 outline-none',
    'focus:bg-site-ink/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink/40',
    'dark:text-zinc-100 dark:focus:bg-white/[0.06] dark:focus-visible:ring-white/50',
    // No hover tint in the phone sheet: it slides up under the finger, and the row there would look chosen.
    sheet ? 'h-11' : 'h-9 hover:bg-site-ink/[0.04] dark:hover:bg-white/[0.06]',
  );

  useEffect(() => {
    const items = itemsIn(menu.current);
    const to = opened.current === 'first' ? items[0] : opened.current === 'last' ? items.at(-1) : menu.current;
    to?.focus({ preventScroll: true });
  }, [opened]);

  /** The pointer takes focus with it, so only one row is ever lit. */
  const follow = (e: PointerEvent<HTMLElement>) => { if (e.pointerType === 'mouse') e.currentTarget.focus({ preventScroll: true }); };

  const link = (href: string, label: string, Icon: LucideIcon, extra?: React.ReactNode) => (
    <Link role="menuitem" tabIndex={-1} href={href} className={row} onPointerMove={follow} onClick={() => onClose(false)}>
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {extra}
    </Link>
  );
  const divider = <div role="separator" className="mx-4 h-px bg-[#ECE8E2] dark:bg-white/10" />;
  const group = sheet ? 'py-1.5' : 'p-2';

  return (
    <div
      ref={menu} id={id} role="menu" tabIndex={-1} aria-label="Account menu" aria-describedby={whoId} className="outline-none"
      onKeyDown={(e) => { if (e.key === 'Tab') onTab(); else moveFocus(e, menu.current); }}
    >
      {/* Who is signed in. It says so, and does nothing. */}
      <div role="presentation" id={whoId} className={cn('flex gap-3', sheet ? 'py-3' : 'p-4')}>
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-site-sand text-[15px] font-medium text-site-ink2 dark:bg-white dark:text-zinc-900">{who.initial}</span>
        <div className="min-w-0 flex-1">
          <OneLine text={who.name} className="text-[15px] font-medium leading-5 text-site-ink2 dark:text-zinc-100" />
          <OneLine text={who.email} className={cn('text-[13px] leading-4', GREY)} />
          <div className="mt-1.5 flex min-w-0 items-center gap-2">
            <span className="shrink-0 rounded-[6px] bg-site-ink/[0.06] px-1.5 py-0.5 text-[12px] font-medium leading-4 text-site-ink2 dark:bg-white/10 dark:text-zinc-200">{who.roleLabel}</span>
            {who.businessName && <span className="min-w-0"><OneLine text={who.businessName} className={cn('text-[13px] leading-4', GREY)} /></span>}
          </div>
        </div>
      </div>
      {divider}
      <div role="none" className={group}>
        {role === 'super_admin' && link('/admin/settings', 'Platform settings', Settings)}
        {link('/admin/account/password', 'Your password', KeyRound)}
        {link('/admin/account/sessions', 'Active sessions', ShieldCheck,
          devices !== null && <span className={cn('shrink-0 text-[13px] font-normal tabular-nums', GREY)}>{devices} {devices === 1 ? 'device' : 'devices'}</span>)}
      </div>
      {divider}
      <div role="none" className={group}>
        <button
          type="button" role="menuitem" tabIndex={-1} aria-disabled={leaving || undefined} onPointerMove={follow} onClick={() => { if (!leaving) onSignOut(); }}
          className={cn(row, '!text-red-600 focus:!bg-red-50 focus-visible:!ring-red-500/40 dark:!text-red-400 dark:focus:!bg-red-500/10', !sheet && 'hover:!bg-red-50 dark:hover:!bg-red-500/10', leaving && 'cursor-default')}
        >
          {leaving ? <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" /> : <LogOut aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.75} />}
          {leaving ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </div>
  );
}
