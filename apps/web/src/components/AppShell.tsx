'use client';

// Side-effect only: installs the MOCK_MODE window.fetch patch before any
// child page's own effects can fire their first raw fetch('/api/...')
// call. No-op when MOCK_MODE is off. Must stay the first import in this
// file — AppShell mounts on every /admin/* page, so this is the earliest
// guaranteed point to install it.
import '@/lib/mock/installMockFetch';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PoweredByFooter } from './PoweredByFooter';
import {
  BarChart2,
  Building2,
  Inbox,
  Megaphone,
  CalendarClock,
  Menu,
  Plug,
  Settings,
  CreditCard,
  Search,
  Link2,
  TrendingUp,
  ClipboardCheck,
} from 'lucide-react';
import { useEffect, useState, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '@/components/ui/toast';
import { NoAccess } from '@/components/ui/NoAccess';
import { mayLeave } from '@/lib/leaveGuard';
import { EscalationToast } from '@/components/EscalationToast';
import { BillingLockout, PausedLockout, SetPasswordLockout } from '@/components/Lockouts';
import { api } from '@/lib/api';
import { normalizeColor, withAlpha } from '@/lib/color';
import { businessHref, businessNav, deniedSection, landingHref, lockoutFor } from '@/lib/businessNav';
import { cn } from '@/lib/cn';
import { useIdleHeartbeat } from '@/lib/useIdleHeartbeat';
import { ThemeProvider } from '@/components/ThemeProvider';
import type { Me, Studio } from '@/lib/types';
import { RoughFilter } from '@/components/site/SiteIcon';
import { AppSidebar, isCurrent, type NavItem, type SidebarBusiness } from '@/components/AppSidebar';

/** The studio id in an /admin/studios/{id}/… path. "/admin/studios/new" is the create page, not a studio. */
function studioIdFromPath(path: string): string | undefined {
  const id = path.match(/\/admin\/studios\/([^/]+)/)?.[1];
  return id === 'new' ? undefined : id;
}

/**
 * The sidebar rows for this user. Inside a studio (a studio user always; a super admin once they open one) it is
 * the one list from lib/businessNav.ts, in the same order for every role. Otherwise the platform list (super admin only).
 */
function navItemsFor(me: Me, currentPath: string, glofoxConnected = false): NavItem[] {
  const sid = me.role === 'super_admin' ? studioIdFromPath(currentPath) : me.studioId;

  if (sid) {
    const base = `/admin/studios/${sid}`;
    return businessNav(me, { glofoxConnected }).map((item): NavItem => {
      const href = businessHref(sid, item);
      const Icon = item.icon;
      return {
        // Settings opens on its first section; the row stays active on every /settings… route.
        href: item.segment === 'settings' ? `${href}/general` : href,
        label: item.label,
        hint: item.hint,
        section: item.group || undefined,
        icon: <Icon className="h-[18px] w-[18px]" />,
        match: item.segment === '' ? (p) => p === base : (p) => p.startsWith(href),
      };
    });
  }

  if (me.role !== 'super_admin') return [];
  // (the platform list below only runs for a super admin)
  // Platform level (not inside a studio)
  return [
    {
      href: '/admin/studios',
      label: 'Studios',
      icon: <Building2 className="h-[18px] w-[18px]" />,
      match: (p) => p === '/admin' || p.startsWith('/admin/studios'),
      section: 'Workspace',
    },
    {
      href: '/admin/campaigns',
      label: 'Campaigns',
      icon: <Megaphone className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/campaigns'),
      section: 'Workspace',
    },
    {
      href: '/admin/leads',
      label: 'Leads',
      icon: <Inbox className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/leads'),
      section: 'Workspace',
    },
    {
      href: '/admin/social-planner',
      label: 'Social Planner',
      icon: <CalendarClock className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/social-planner'),
      section: 'Workspace',
    },
    {
      href: '/admin/analytics',
      label: 'Analytics',
      icon: <TrendingUp className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/analytics'),
      section: 'Workspace',
    },
    {
      href: '/admin/payments',
      label: 'Payments',
      icon: <CreditCard className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/payments'),
      section: 'Billing',
    },
    {
      href: '/admin/llm-monitoring',
      label: 'LLM Monitor',
      icon: <BarChart2 className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/llm-monitoring'),
      section: 'Monitoring',
    },
    {
      href: '/admin/eval-report',
      label: 'Eval Report',
      icon: <ClipboardCheck className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/eval-report'),
      section: 'Monitoring',
    },
    {
      href: '/admin/crm-integrations',
      label: 'CRM Integrations',
      icon: <Link2 className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/crm-integrations'),
      section: 'Integrations',
    },
    {
      href: '/admin/settings',
      label: 'Settings',
      icon: <Settings className="h-[18px] w-[18px]" />,
      match: (p) => p.startsWith('/admin/settings'),
      section: 'Admin',
    },
  ];
}

/** Name, slug, logo, brand colour and Glofox state of the studio a super admin has opened (a studio user's come with `me.studio`). */
function useOpenedBusiness(me: Me, studioId: string | undefined) {
  const [info, setInfo] = useState<{ id: string; name: string; slug: string; logoUrl: string; brandColor: string; glofox: boolean } | null>(null);
  const superAdminInBusiness = me.role === 'super_admin' && !!studioId;
  useEffect(() => {
    if (!superAdminInBusiness || !studioId) return;
    let off = false;
    void Promise.all([
      api<Studio>(`/api/v1/me/studios/${studioId}`),
      api<{ connected?: boolean; connection?: { crmProviderId: string } }>(`/api/v1/admin/studios/${studioId}/crm-connections`).catch(() => null),
      api<{ providers: { id: string; name: string }[] }>('/api/v1/admin/crm-providers').catch(() => null),
    ]).then(([studio, conn, prov]) => {
      if (off) return;
      const pid = conn?.connected ? conn.connection?.crmProviderId : undefined;
      const provider = prov?.providers.find((x) => x.id === pid);
      setInfo({ id: studioId, name: studio.name, slug: studio.slug, logoUrl: studio.logoUrl ?? '', brandColor: studio.brandColor, glofox: /glofox/i.test(provider?.name ?? pid ?? '') });
    }).catch(() => {
      // The studio can't be read: a plain header instead of a loading one that never ends.
      if (!off) setInfo({ id: studioId, name: 'This studio', slug: '', logoUrl: '', brandColor: '#121318', glofox: false });
    });
    return () => { off = true; };
  }, [superAdminInBusiness, studioId]);
  return superAdminInBusiness && info?.id === studioId ? info : null;
}

const rememberSidebar = (collapsed: boolean) => { document.cookie = `sidebar-collapsed=${collapsed}; path=/; max-age=31536000; samesite=lax`; };

export function AppShell({ me, sidebarCollapsed, children }: {
  me: Me;
  /** The `sidebar-collapsed` cookie, read on the server. Undefined: nothing saved yet. */
  sidebarCollapsed?: boolean;
  children: ReactNode;
}) {
  const isStudio = (me.role === 'studio_admin' || me.role === 'studio_staff') && !!me.studio;

  // All hooks must run unconditionally — keep them above the lockout branch.
  useIdleHeartbeat();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(!!sidebarCollapsed);
  // A studio user is always scoped to their own studio; a super admin only has one when browsing into it.
  const activeStudioId = isStudio ? me.studioId! : studioIdFromPath(pathname);
  const opened = useOpenedBusiness(me, activeStudioId);
  // A super admin inside a studio sees what the studio sees: its tint.
  const brand = normalizeColor(isStudio ? me.studio!.brandColor : opened?.brandColor ?? '#121318');
  const landing = landingHref(me);
  // The sidebar's header: a studio user's own studio, the one a super admin has open, or (undefined) the platform.
  const header: SidebarBusiness | undefined = isStudio ? me.studio! : activeStudioId ? opened : undefined;
  // Staff only: a section their role doesn't include shows NoAccess instead of the page (checked on every navigation).
  const denied = activeStudioId ? deniedSection(me, pathname) : null;

  useEffect(() => {
    if (denied === 'Dashboard' && landing) router.replace(landing);
  }, [denied, landing, router]);

  // Pages that navigate away right after an action leave their message in sessionStorage; show it with the shared toast.
  const checkToast = () => {
    const raw = sessionStorage.getItem('studiox_toast');
    if (raw) {
      sessionStorage.removeItem('studiox_toast');
      try {
        const parsed = JSON.parse(raw) as { message: string; type?: 'success' | 'error' };
        toast(parsed.message, parsed.type);
      } catch (e) {
        console.error(e);
      }
    }
  };

  useEffect(() => {
    checkToast();
  }, [pathname]);

  useEffect(() => {
    window.addEventListener('studiox_toast_update', checkToast);
    return () => {
      window.removeEventListener('studiox_toast_update', checkToast);
    };
  }, []);

  const mainRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrolled(e.currentTarget.scrollTop > 90);
  };

  useEffect(() => {
    setScrolled(false);
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [pathname]);

  // Before the cookie, the choice lived in localStorage: carry it over once.
  useEffect(() => {
    if (sidebarCollapsed !== undefined) return;
    try {
      if (localStorage.getItem('sidebar-collapsed') !== 'true') return;
    } catch { return; }
    setIsCollapsed(true);
    rememberSidebar(true);
  }, [sidebarCollapsed]);

  const handleToggleSidebar = () => {
    rememberSidebar(!isCollapsed);
    setIsCollapsed(!isCollapsed);
  };

  // Auto-close the drawer on navigation, and when the window grows into the desktop layout.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onChange = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener('change', onChange);
    return () => desktop.removeEventListener('change', onChange);
  }, []);

  const themeStyle: CSSProperties = {
    ['--brand' as string]: brand,
    ['--brand-soft' as string]: withAlpha(brand, 0.08),
    ['--brand-softer' as string]: withAlpha(brand, 0.16),
    ['--brand-onbrand' as string]: '#ffffff',
  };

  // Full-screen lockouts replace the whole shell. The backend 403s the matching endpoints too; these are the UX wrapper.
  const lockout = lockoutFor(me, pathname);
  if (lockout === 'password') return <SetPasswordLockout me={me} />;

  // Two-factor setup is required before anything else works, so it renders full-screen in its own login-style layout,
  // outside the shell. The only way out is its "Sign out" button.
  if (pathname.startsWith('/admin/2fa-setup')) return <>{children}</>;

  if (lockout === 'paused') return <PausedLockout me={me} />;
  if (lockout === 'billing') return <BillingLockout me={me} />;

  const heroPage = pathname === '/admin/studios';
  // One top bar everywhere: the floating glass pill. Inbox keeps it in flow and full width, because
  // its tab switcher and channel selector live in the bar and its panes fill the screen height.
  const floatingBar = !pathname.includes('/inbox');

  return (
    <ThemeProvider me={me}>
    <div
      // `app-shell` scopes the website's icon style to the whole admin app (globals.css, "Icons").
      className={cn('app-shell text-zinc-900 dark:text-zinc-100', pathname.includes('/inbox') ? 'min-h-dvh' : 'min-h-screen')}
      style={themeStyle}
    >
      <RoughFilter />

      {/* The Inbox fills the screen at every width, so its list and thread scroll inside it and the composer stays put. */}
      <div className={cn('lg:flex lg:h-screen lg:items-stretch', pathname.includes('/inbox') && 'flex h-dvh items-stretch')}>
        <AppSidebar
          me={me}
          pathname={pathname}
          items={navItemsFor(me, pathname, !!opened?.glofox)}
          business={header}
          inOpenedBusiness={me.role === 'super_admin' && !!activeStudioId}
          mobileOpen={mobileOpen}
          onClose={() => setMobileOpen(false)}
          collapsed={isCollapsed}
          onToggle={handleToggleSidebar}
        />
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-page)] [.glass_&]:bg-transparent">
          <Topbar me={me} overlay={floatingBar} onMenuClick={() => setMobileOpen(true)} glofoxConnected={!!opened?.glofox} />
          <main
            ref={mainRef}
            onScroll={handleScroll}
            className={cn(
              "relative flex-1 overflow-y-auto",
              pathname.includes('/inbox') ? "p-0 overflow-hidden"
                : heroPage ? "px-4 pb-6 pt-2 sm:px-6 lg:px-8 lg:pb-8" // the studios page's sky hero sits under the floating top bar
                : "px-4 pb-6 pt-[86px] sm:px-6 lg:px-8 lg:pb-8" // 22px + 52px bar + 12px: content starts below it and scrolls under the glass
            )}
          >
            {denied ? <NoAccess section={denied} homeHref={landing ?? undefined} /> : children}
            {/* Scrolls with the content, so it never takes screen height; Inbox (fixed-height) keeps it pinned below. */}
            {!pathname.includes('/inbox') && <PoweredByFooter className="mt-6" />}
          </main>
          {pathname.includes('/inbox') && <PoweredByFooter />}
        </div>
      </div>

      <EscalationToast studioId={activeStudioId} enabled={me.role !== 'studio_staff' || !me.permissions || me.permissions.includes('inbox')} />
    </div>
    </ThemeProvider>
  );
}

/** The title shown in the top-bar pill (and the browser tab) for a route. */
function pageTitleFor(pathname: string): string {
  let pageTitle = '';

  if (pathname.includes('/inbox')) {
    // Icon + title only — no Live/Stream badges, since the Inbox page's
    // own tab switcher (centered) and channel selector (next to the
    // profile menu) already fill the rest of this row.
    pageTitle = 'Inbox';
  } else if (pathname.includes('/pipeline')) {
    pageTitle = 'Pipeline';
  } else if (pathname.includes('/campaigns/new')) {
    pageTitle = 'New Campaign';
  } else if (pathname.includes('/campaigns')) {
    pageTitle = 'Campaigns';
  } else if (pathname.includes('/leads')) {
    pageTitle = 'Leads';
  } else if (pathname.includes('/social-planner')) {
    pageTitle = 'Social Planner';
  } else if (pathname.includes('/payments')) {
    pageTitle = 'Payments';
  } else if (pathname.includes('/channels')) {
    pageTitle = 'Channels';
  } else if (pathname.includes('/attendance')) {
    pageTitle = 'Attendance';
  } else if (pathname.includes('/knowledge-base')) {
    pageTitle = 'Knowledge Base';
  } else if (pathname.includes('/decision-trees')) {
    pageTitle = 'Decision Trees';
  } else if (pathname.includes('/llm-monitoring')) {
    pageTitle = 'LLM Monitor';
  } else if (pathname.includes('/eval-report')) {
    pageTitle = 'Eval Report';
  } else if (pathname.includes('/templates')) {
    pageTitle = 'Templates';
  } else if (pathname.includes('/birthdays')) {
    pageTitle = 'Birthdays';
  } else if (pathname.includes('/settings')) {
    pageTitle = 'Settings';
  } else if (pathname === '/admin/studios' || pathname === '/admin') {
    pageTitle = 'Studios';
  } else if (pathname.includes('/analytics')) {
    pageTitle = 'Analytics';
  } else if (pathname.includes('/crm-integrations')) {
    pageTitle = 'CRM Integrations';
  } else if (pathname.includes('/users')) {
    pageTitle = 'Team';
  } else if (pathname.includes('/roles')) {
    pageTitle = 'Roles';
  } else if (pathname.includes('/account/sessions')) {
    pageTitle = 'Active Sessions';
  } else if (pathname.includes('/account/password')) {
    pageTitle = 'Your Password';
  } else if (pathname.includes('/2fa-setup')) {
    pageTitle = 'Two-Factor Authentication';
  } else if (pathname.endsWith('/studios/new')) {
    pageTitle = 'New Studio';
  } else {
    pageTitle = 'Dashboard';
  }
  return pageTitle;
}

function Topbar({
  me,
  onMenuClick,
  overlay,
  glofoxConnected,
}: {
  me: Me;
  onMenuClick: () => void;
  overlay: boolean;
  glofoxConnected: boolean;
}) {
  const pathname = usePathname();

  const pageTitle = pageTitleFor(pathname);
  const homeHero = pathname === '/admin/studios';
  const inInbox = /^\/admin\/studios\/[^/]+\/inbox/.test(pathname);
  // A campaign's own page and a decision tree's editor put "{Section} / {name}" in the title's place (components/TopBarCrumb: only
  // the page knows the name). Until they do, and on their no-access and not-found states, the plain title stays.
  const ownTitle = /^\/admin\/studios\/[^/]+\/(campaigns\/(?!new$)|decision-trees\/(?!follow-ups$))[^/]+$/.test(pathname);
  return (
    // The glass pill: floats 22px from the top and content scrolls under it
    // (`overlay`, every page but Inbox). Only the Studios home keeps the centred 940px pill over its sky hero;
    // every other page fills the bar to the content width, its edges in line with the page's cards (same gutters as <main>).
    <header className={cn('z-20 shrink-0', homeHero ? 'px-2 sm:px-4 lg:px-6' : 'px-4 sm:px-6 lg:px-8', overlay ? 'pointer-events-none absolute inset-x-0 top-0 pt-[22px]' : 'relative pt-3')}>
      <div
        className={cn(
          'site-glass pointer-events-auto relative mx-auto flex h-[52px] items-center gap-2 rounded-[26px] pl-2 pr-2 sm:gap-3',
          'dark:bg-zinc-900/80 dark:bg-none dark:shadow-none dark:ring-1 dark:ring-white/10',
          homeHero ? 'max-w-[940px] lg:pl-5' : 'w-full lg:pl-6',
        )}
      >
        <button
          type="button"
          onClick={onMenuClick}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-site-ink hover:bg-white/70 lg:hidden dark:text-zinc-200 dark:hover:bg-white/10"
          aria-label="Open menu"
          suppressHydrationWarning
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className={cn('flex min-w-0 items-center gap-3', ownTitle ? 'shrink' : 'shrink-0')}>
          {pathname.endsWith('/studios/new') && (
            <span className="hidden items-center gap-3 text-[15px] text-[var(--text-secondary)] sm:flex">
              <Link href="/admin/studios" className="transition-colors hover:text-[var(--text-primary)]">Studios</Link>
              <span aria-hidden>/</span>
            </span>
          )}
          {/^\/admin\/studios\/[^/]+\/campaigns\/new$/.test(pathname) && (
            <span className="hidden items-center gap-3 text-[15px] text-[var(--text-secondary)] sm:flex">
              <Link href={pathname.replace(/\/new$/, '')} className="transition-colors hover:text-[var(--text-primary)]">Campaigns</Link>
              <span aria-hidden>/</span>
            </span>
          )}
          {pageTitle && (
            <h1 className={cn('whitespace-nowrap font-display text-[22px] font-normal leading-none tracking-[-0.02em] text-site-ink2 sm:text-[26px] dark:text-white', ownTitle && '[&:has(+#topbar-actions-left:not(:empty))]:hidden')}>
              {pageTitle}
            </h1>
          )}
          {/* Left-side actions portal. */}
          <div id="topbar-actions-left" className="flex min-w-0 items-center gap-2.5 empty:hidden [&_select]:max-w-[38vw] [&_select]:sm:max-w-none [&_select]:truncate" />
        </div>

        {/* The Inbox's section tabs sit in the flow beside the title (a Select on phones), so they can't cover it. */}
        {inInbox && <div id="topbar-actions-center" className="flex min-w-0 flex-1 justify-center" />}

        <div className={cn('flex justify-center', inInbox ? 'shrink-0' : ownTitle ? 'min-w-10 flex-1 xl:min-w-[220px]' : 'min-w-0 flex-1')}>
          {/* A page with its own search puts it here (Pipeline); "Search pages" keeps ⌘K there. */}
          <div id="topbar-actions-fill" className="flex w-full justify-center empty:hidden" />
          <CommandPaletteTrigger me={me} glofoxConnected={glofoxConnected} hideButton={pathname.endsWith('/pipeline')} compact={inInbox || ownTitle} />
        </div>

        <div id="topbar-actions" className="flex shrink-0 items-center gap-2 empty:hidden [&_select]:max-w-[38vw] [&_select]:sm:max-w-none [&_select]:truncate" />
      </div>
    </header>
  );
}

// Global Cmd/Ctrl+K search — jumps to any nav tab the signed-in user has
// access to (same list the sidebar renders, via navItemsFor). A pill trigger
// with a keyboard-shortcut hint, opening a centered overlay with a search
// input, a filtered "Navigation" list, and arrow/enter/esc footer hints.
type PaletteResult =
  | { type: 'nav'; key: string; item: NavItem }
  | { type: 'studio'; key: string; studio: Studio };

function CommandPaletteTrigger({
  me,
  glofoxConnected,
  hideButton = false,
  compact = false,
}: {
  me: Me;
  glofoxConnected: boolean;
  // Keeps the ⌘K listener and modal working without showing the visible
  // trigger pill — used on pages that fill this row with their own controls.
  hideButton?: boolean;
  /** A round icon button until 1280px, then a short field: for a row that also holds the Inbox's tabs. */
  compact?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // Studios are searchable too (super-admin only, where the full list is
  // visible) — fetched lazily the first time the palette opens rather than
  // on every page load.
  const [studios, setStudios] = useState<Studio[] | null>(null);
  const studiosLoadedRef = useRef(false);

  useEffect(() => {
    if (open && me.role === 'super_admin' && !studiosLoadedRef.current) {
      studiosLoadedRef.current = true;
      api<{ studios: Studio[] }>('/api/v1/admin/studios')
        .then((res) => setStudios(res.studios))
        .catch(() => setStudios([]));
    }
  }, [open, me.role]);

  const allNavItems = navItemsFor(me, pathname, glofoxConnected);
  // Only a super admin can search studios; everyone else searches the pages they can see.
  const searchLabel = me.role === 'super_admin' ? 'Search studios and pages' : 'Search pages';
  const q = query.trim().toLowerCase();
  const navMatches = q ? allNavItems.filter((i) => (i.hint ?? i.label).toLowerCase().includes(q)) : allNavItems;
  const studioMatches = q
    ? (studios ?? []).filter((s) =>
        s.name.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q) || (s.contactEmail ?? '').toLowerCase().includes(q),
      )
    : [];

  const results: PaletteResult[] = [
    ...navMatches.map((item): PaletteResult => ({ type: 'nav', key: `nav-${item.href}`, item })),
    ...studioMatches.map((studio): PaletteResult => ({ type: 'studio', key: `studio-${studio.id}`, studio })),
  ];

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      // No row pre-highlighted on open — only once the user actually
      // navigates with the arrow keys or hovers a row.
      setActiveIndex(-1);
      // Let the overlay mount before focusing.
      requestAnimationFrame(() => inputRef.current?.focus());
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query]);

  function activate(result: PaletteResult) {
    setOpen(false);
    const href = result.type === 'studio' ? `/admin/studios/${result.studio.id}` : result.item.href;
    // A screen with unsaved input asks first (lib/leaveGuard.ts).
    void mayLeave().then((ok) => { if (ok) router.push(href); });
  }

  function onInputKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const result = results[activeIndex];
      if (result) activate(result);
    }
  }

  return (
    <>
      {!hideButton && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={searchLabel}
          className={cn(
            // [container-type]: the label below picks its length from the button's own width.
            'flex h-10 items-center gap-2.5 rounded-full [container-type:inline-size] bg-white/70 text-left text-[15px] text-site-ink/60 ring-1 ring-black/[0.06] transition-colors hover:bg-white dark:bg-white/10 dark:text-zinc-300 dark:ring-white/10',
            compact ? 'w-10 justify-center xl:w-[220px] xl:justify-start xl:px-4' : 'w-10 justify-center sm:w-full sm:max-w-[380px] sm:justify-start sm:px-4',
          )}
        >
          <Search className="h-[18px] w-[18px] shrink-0 text-site-ink/70 dark:text-zinc-300" />
          <span className={cn('hidden flex-1 truncate', compact ? 'xl:block' : 'sm:block')}>
            {/* The whole label only where it fits; a narrow button says "Search" rather than cutting it off. */}
            <span className="[@container(min-width:300px)]:hidden">Search</span>
            <span className="hidden [@container(min-width:300px)]:inline">{searchLabel}</span>
          </span>
          <kbd className={cn('hidden shrink-0 font-sans text-[13px] text-site-ink/50 dark:text-zinc-400', compact ? 'xl:block' : 'sm:block')}>⌘K</kbd>
        </button>
      )}

      {open && createPortal(
        <div className="fixed inset-0 z-[200] flex items-start justify-center bg-zinc-950/70 backdrop-blur-sm px-4 pt-[14vh]" onClick={() => setOpen(false)}>
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
              <Search className="h-4 w-4 shrink-0 text-zinc-400" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder={`${searchLabel}…`}
                className="w-full bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-white"
              />
              <kbd className="shrink-0 rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[12px] font-bold text-zinc-400 dark:border-zinc-700">esc</kbd>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {results.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-zinc-400">No matches.</p>
              ) : (
                <>
                  {navMatches.length > 0 && (
                    <div className="px-3 pb-1 pt-2 text-[12px] text-zinc-400">Pages</div>
                  )}
                  {results.map((result, idx) => {
                    const isHighlighted = idx === activeIndex;
                    const isFirstStudio = result.type === 'studio' && idx === navMatches.length;
                    const rowClass = cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition-colors',
                      isHighlighted
                        ? 'bg-[var(--accent-soft,rgba(18,19,24,0.12))] text-[var(--text-primary)]'
                        : 'text-zinc-600 dark:text-zinc-300',
                    );
                    return (
                      <div key={result.key} className="contents">
                        {isFirstStudio && (
                          <div className="px-3 pb-1 pt-3 text-[12px] text-zinc-400">Studios</div>
                        )}
                        {result.type === 'nav' ? (
                          <button type="button" onClick={() => activate(result)} onMouseEnter={() => setActiveIndex(idx)} className={rowClass}>
                            <span className="shrink-0">{result.item.icon}</span>
                            <span className="flex-1 truncate">{result.item.hint ?? result.item.label}</span>
                            {result.item.section && <span className="shrink-0 text-[12px] font-normal text-zinc-400">{result.item.section}</span>}
                            {isCurrent(result.item, pathname) && (
                              <span className="shrink-0 text-[12px] font-bold text-zinc-400">Current</span>
                            )}
                          </button>
                        ) : (
                          <button type="button" onClick={() => activate(result)} onMouseEnter={() => setActiveIndex(idx)} className={rowClass}>
                            <span className="shrink-0"><Building2 className="h-[18px] w-[18px]" /></span>
                            <span className="flex-1 truncate">{result.studio.name}</span>
                            <span className="shrink-0 font-mono text-[12px] font-bold text-zinc-400">/{result.studio.slug}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            <div className="flex items-center gap-4 border-t border-zinc-100 px-4 py-2 text-[12px] font-bold text-zinc-400 dark:border-zinc-800">
              <span className="flex items-center gap-1"><kbd className="rounded border border-zinc-200 px-1 dark:border-zinc-700">↑</kbd><kbd className="rounded border border-zinc-200 px-1 dark:border-zinc-700">↓</kbd> navigate</span>
              <span className="flex items-center gap-1"><kbd className="rounded border border-zinc-200 px-1 dark:border-zinc-700">↵</kbd> open</span>
              <span className="flex items-center gap-1"><kbd className="rounded border border-zinc-200 px-1 dark:border-zinc-700">esc</kbd> close</span>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
