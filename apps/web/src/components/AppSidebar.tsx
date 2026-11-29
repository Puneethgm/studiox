'use client';

// The left sidebar (screen 49, "Quiet rail"): 240px or 64px from 1024px, and a 288px drawer below it. Three parts in a
// column: the header (pinned), the menu (scrolls, with a soft fade while more is below) and the profile row (pinned).
// AppShell builds the rows, the same list ⌘K searches; this file only draws them.
import Link from 'next/link';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { ProfileRow } from '@/components/account/AccountMenu';
import { OneLine } from '@/components/OneLine';
import { SiteLogo } from '@/components/site/Logo';
import { Dialog } from '@/components/ui/Dialog';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { brandInitials } from '@/lib/color';
import type { Me } from '@/lib/types';
import { PRODUCT } from '@/config/InfAIraSocial';

export interface NavItem {
  href: string;
  label: string;
  /** Longer name for the tooltip and ⌘K (see BusinessNavItem.hint). */
  hint?: string;
  icon: ReactNode;
  match?: (pathname: string) => boolean;
  /** The group it belongs to. A row with none sits alone (the business Dashboard). */
  section?: string;
}

/** The business in the header. `null` while a super admin's opened business is still loading. */
export type SidebarBusiness = { name: string; slug: string; logoUrl?: string } | null;

export const isCurrent = (item: NavItem, pathname: string) => (item.match ? item.match(pathname) : pathname === item.href);

const SURFACE = 'bg-white text-site-ink dark:bg-[var(--bg-card)] dark:text-zinc-100 [.glass_&]:bg-white/70 [.glass_&]:backdrop-blur-xl [.glass.dark_&]:bg-[#101112]/70';
const HAIRLINE = 'border-[#ECE8E2] dark:border-[var(--border-default)] [.glass.dark_&]:border-white/10';
const GREY = 'text-[#6B6862] dark:text-zinc-400';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-site-ink2 dark:focus-visible:ring-white';
/** The 28px ghost button: no border, a tint on hover. */
const GHOST = cn('grid h-7 w-7 shrink-0 place-items-center rounded-[8px] transition-colors hover:bg-site-ink/[0.05] hover:text-site-ink dark:hover:bg-white/5 dark:hover:text-white', GREY, FOCUS);
const ROW = cn('flex items-center rounded-[10px] transition-colors focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950', FOCUS);
// Where you are: a soft sand highlight (dark and glass themes keep it readable).
const ROW_CURRENT = 'bg-[#F1ECE3] font-medium text-site-ink dark:bg-white/[.12] dark:text-white [.glass_&]:bg-[#EFE7D9]/80 [.glass.dark_&]:bg-white/[.14]';
const ROW_IDLE = 'text-site-ink hover:bg-site-ink/[0.04] dark:text-zinc-300 dark:hover:bg-white/5';

/** The business's logo, or its initials on sand when there is none or it fails to load. */
function Tile({ business }: { business: SidebarBusiness }) {
  const [broken, setBroken] = useState('');
  const logo = business?.logoUrl;
  return (
    <span className={cn('grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-site-sand text-[13px] font-medium text-site-ink2', !business && 'animate-pulse')}>
      {logo && broken !== logo
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logo} alt="" className="h-full w-full object-cover" onError={() => setBroken(logo)} />
        : business ? brandInitials(business.name) : null}
    </span>
  );
}

interface BodyProps {
  me: Me;
  pathname: string;
  items: NavItem[];
  /** Undefined: the platform sidebar (the wordmark, no business). */
  business?: SidebarBusiness;
  /** A super admin inside a business: the way back to all of them. */
  inOpenedBusiness: boolean;
  collapsed: boolean;
  /** The phone drawer: taller rows, a close button, and picking a page closes it. */
  drawer?: boolean;
  onToggle: () => void;
  onClose: () => void;
}

/**
 * Collapse and expand: a tab on the sidebar's right edge, level with the logo. It sits outside the sidebar's box (which clips
 * what's in it) and stays the same element when the width changes, so keyboard focus stays on it.
 */
function EdgeToggle({ collapsed, onToggle, platform }: { collapsed: boolean; onToggle: () => void; platform: boolean }) {
  const verb = collapsed ? 'Expand' : 'Collapse';
  const Chevron = collapsed ? ChevronRight : ChevronLeft;
  return (
    <Tooltip label={verb} side="right" delay={300}>
      <button
        type="button" onClick={onToggle} aria-label={`${verb} sidebar`} aria-expanded={!collapsed}
        // White, outlined on three sides. One pixel over the sidebar's own hairline, so the tab reads as part of the sidebar.
        className={cn('absolute left-full -ml-px grid h-8 w-[25px] place-items-center rounded-r-[8px] border border-l-0 bg-white text-site-ink shadow-[3px_2px_8px_-2px_rgba(18,19,24,.14)] transition-colors hover:bg-[#F5F2EC] focus-visible:ring-offset-2', platform ? 'top-[22px]' : 'top-[14px]', HAIRLINE, FOCUS)}
      >
        <Chevron aria-hidden="true" className="h-4 w-4" strokeWidth={2.25} />
      </button>
    </Tooltip>
  );
}

function Header({ business, inOpenedBusiness, collapsed, drawer, onClose }: BodyProps) {
  const platform = business === undefined;
  const close = drawer && (
    <button type="button" onClick={onClose} aria-label="Close menu" className={cn(GHOST, 'h-9 w-9', platform && 'absolute right-2 top-2')}>
      <X aria-hidden="true" className="h-4 w-4" />
    </button>
  );
  // The platform's header is the wordmark, large and centred. It is one height wide or collapsed, with its centre 38px from the
  // top either way (level with the edge tab), so nothing below it moves when the width changes.
  if (platform) {
    return (
      <div className={cn('relative flex h-[92px] shrink-0 flex-col items-center', collapsed ? 'pt-5' : 'pt-3')}>
        {collapsed ? (
          <span role="img" aria-label={PRODUCT.name} className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-site-ink font-display text-[19px] italic leading-none text-white dark:bg-white dark:text-zinc-900">{PRODUCT.monogram}</span>
        ) : (
          <>
            <SiteLogo className="h-[52px] w-auto text-site-ink2 dark:text-white" />
            <p className={cn('mt-1 text-[12px] leading-4', GREY)}>Platform admin</p>
          </>
        )}
        {close}
      </div>
    );
  }
  return (
    <div className="shrink-0">
      {inOpenedBusiness && !collapsed && (
        // Both stay on one line: at 240px they have under 4px to spare.
        <div className="flex h-9 items-end justify-between gap-1 pl-3 pr-2.5">
          <Link href="/admin/studios" onClick={drawer ? onClose : undefined} className={cn('-ml-1 flex h-6 items-center gap-1 whitespace-nowrap rounded-[8px] px-1 text-[13px] hover:text-site-ink dark:hover:text-white', GREY, FOCUS)}>
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            All businesses
          </Link>
          <span className="mb-[3px] shrink-0 whitespace-nowrap rounded-[6px] bg-site-sand px-1.5 text-[12px] font-medium leading-[18px] text-site-ink2">Platform admin</span>
        </div>
      )}
      {/* 60px whether wide or collapsed, so nothing below it moves when the width changes. */}
      <div className={cn('flex min-h-[60px] items-center gap-2.5', collapsed ? 'justify-center' : 'px-3', inOpenedBusiness && !collapsed && 'min-h-11')}>
        <Tooltip label={business?.name ?? 'Loading'} side="right" delay={300} disabled={!collapsed}>
          <span className="shrink-0">
            <Tile business={business} />
            {collapsed && <span className="sr-only">{business?.name}</span>}
          </span>
        </Tooltip>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            {business ? (
              <>
                <OneLine text={business.name} className="text-[14px] font-medium leading-[18px]" />
                <span className={cn('block truncate font-mono text-[12px] leading-4', GREY)}>{business.slug && `/${business.slug}`}</span>
              </>
            ) : (
              <span aria-label="Loading the business" className="block space-y-1.5">
                <span className="block h-3 w-28 animate-pulse rounded bg-site-ink/[.07]" />
                <span className="block h-3 w-20 animate-pulse rounded bg-site-ink/[.07]" />
              </span>
            )}
          </div>
        )}
        {close}
      </div>
    </div>
  );
}

/** One menu row. Collapsed, it is the icon alone with the page's name in a tooltip. */
function Row({ href, label, tip, icon, current, collapsed, drawer, onClick }: {
  href: string; label: string; tip?: string; icon: ReactNode; current: boolean; collapsed: boolean; drawer?: boolean; onClick?: () => void;
}) {
  return (
    <Tooltip label={tip ?? label} side="right" delay={300} disabled={!collapsed && !tip}>
      <Link
        href={href}
        onClick={onClick}
        aria-current={current ? 'page' : undefined}
        aria-label={collapsed ? label : undefined}
        className={cn(ROW, drawer ? 'h-11 text-[15px]' : 'h-[34px] text-[14px]', collapsed ? 'mx-auto w-10 justify-center' : 'mx-2 gap-2.5 pl-[13px] pr-2', current ? ROW_CURRENT : ROW_IDLE)}
      >
        <span aria-hidden="true" className="flex shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px]">{icon}</span>
        {!collapsed && <span className="min-w-0 truncate">{label}</span>}
      </Link>
    </Tooltip>
  );
}

function Menu({ items, pathname, inOpenedBusiness, collapsed, drawer, onClose }: BodyProps) {
  const id = useId();
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState(false);
  const read = (el: HTMLElement) => setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 1);

  // The fade shows only while something is hidden below.
  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(() => read(box));
    ro.observe(box);
    if (box.firstElementChild) ro.observe(box.firstElementChild);
    read(box);
    return () => ro.disconnect();
  }, [box]);

  const groups: { label: string; items: NavItem[] }[] = [];
  for (const item of items) {
    const label = item.section ?? '';
    if (groups[groups.length - 1]?.label === label) groups[groups.length - 1]!.items.push(item);
    else groups.push({ label, items: [item] });
  }
  const choose = drawer ? onClose : undefined; // picking a page closes the drawer, even the page you're on
  const divider = <div aria-hidden="true" className={cn('mx-2 my-1.5 border-t', HAIRLINE)} />;

  return (
    <div className="relative min-h-0 flex-1">
      <nav ref={setBox} onScroll={(e) => read(e.currentTarget)} aria-label="Pages" data-sidebar-menu className="no-scrollbar h-full overflow-y-auto overflow-x-hidden py-1">
        <div>
          {inOpenedBusiness && collapsed && (
            <>
              <Row href="/admin/studios" label="All businesses" icon={<ChevronLeft />} current={false} collapsed />
              {divider}
            </>
          )}
          {groups.map((group, i) => {
            const headingId = `${id}-${i}`;
            return (
              <div
                key={group.label || 'top'}
                role={group.label ? 'group' : undefined}
                aria-labelledby={group.label && !collapsed ? headingId : undefined}
                aria-label={group.label && collapsed ? group.label : undefined}
              >
                {collapsed
                  ? i > 0 && divider
                  : group.label
                    ? <p id={headingId} className={cn('pb-1 pl-[21px] pr-3 text-[12px] leading-[14px]', i > 0 && 'pt-5', GREY)}>{group.label}</p>
                    : i > 0 && <div className="pt-5" />}
                <ul className="flex flex-col gap-0.5">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <Row href={item.href} label={item.label} tip={item.hint} icon={item.icon} current={isCurrent(item, pathname)} collapsed={collapsed} drawer={drawer} onClick={choose} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </nav>
      {more && <div aria-hidden="true" data-sidebar-fade className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-t from-[var(--bg-card)] to-transparent" />}
    </div>
  );
}

function Body(props: BodyProps) {
  return (
    <>
      <Header {...props} />
      <Menu {...props} />
      <ProfileRow me={props.me} collapsed={props.collapsed} drawer={props.drawer} />
    </>
  );
}

export function AppSidebar({ mobileOpen, collapsed, ...props }: Omit<BodyProps, 'drawer'> & { mobileOpen: boolean }) {
  return (
    <>
      {/* z-40: the tab lies over the page beside the sidebar. */}
      <div className="relative z-40 hidden shrink-0 lg:flex">
        <EdgeToggle collapsed={collapsed} onToggle={props.onToggle} platform={props.business === undefined} />
        <aside
          aria-label="Primary navigation"
          className={cn('flex h-full flex-col overflow-hidden border-r transition-[width] duration-200 ease-out motion-reduce:transition-none', collapsed ? 'w-16' : 'w-60', SURFACE, HAIRLINE)}
        >
          <Body {...props} collapsed={collapsed} />
        </aside>
      </div>
      {/* Below 1024px. Always the expanded layout, whatever the desktop's saved choice. Closed, it isn't in the page at all
          (nothing to Tab into); open, the dialog holds focus, locks the page behind it, and gives focus back to ☰. */}
      <Dialog open={mobileOpen} onClose={props.onClose} placement="left" widthClassName="max-w-[288px]" label="Menu">
        <div data-sidebar-drawer className={cn('flex h-full min-h-0 flex-col', SURFACE)}>
          <Body {...props} collapsed={false} drawer />
        </div>
      </Dialog>
    </>
  );
}
