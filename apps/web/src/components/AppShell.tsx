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
  Home,
  Inbox,
  KanbanSquare,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessagesSquare,
  Plug,
  Settings,
  Sparkles,
  X,
  CreditCard,
  Database,
  ChevronLeft,
  PanelLeft,
  ChevronDown,
  Search,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  GitBranch,
  Network,
  MessageSquareText,
  Cake,
  Link2,
  TrendingUp,
  Users,
  ShieldCheck,
  ClipboardCheck,
} from 'lucide-react';
import { useEffect, useState, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SettingsModal } from '@/app/admin/studios/[studioId]/settings/SettingsModal';
import { EscalationToast } from '@/components/EscalationToast';
import { changeMyPassword } from '@/app/admin/studios/[studioId]/settings/actions';
import { api } from '@/lib/api';
import { brandInitials, withAlpha } from '@/lib/color';
import { cn } from '@/lib/cn';
import { useIdleHeartbeat } from '@/lib/useIdleHeartbeat';
import { ThemeProvider, useTheme } from '@/components/ThemeProvider';
import type { Me, Studio } from '@/lib/types';

interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  match?: (pathname: string) => boolean;
  // When set, clicking this item opens the Settings modal instead of
  // navigating — href is kept as a fallback (e.g. "open in new tab").
  onClick?: () => void;
  // Matches the permission catalog's key (see identity/permissions).
  // Only consulted for studio_staff — see the filter in navItemsFor.
  // Absent on items (Studios, Analytics, Users, Roles, ...) that aren't
  // gated by the permission catalog at all.
  permKey?: string;
  // Small uppercase group label rendered above this item when it differs
  // from the previous item's section. Only set on the super-admin
  // top-level nav for now — studio-level lists stay flat.
  section?: string;
}

function navItemsFor(me: Me, currentPath: string, onOpenSettings: () => void): NavItem[] {
  // Check if currently viewing a studio (both super_admin and studio_admin can do this)
  const studioMatch = currentPath.match(/\/admin\/studios\/([^/]+)/);
  const currentStudioId = studioMatch?.[1];

  if (me.role === 'super_admin') {
    // If viewing a specific studio, show full studio-level nav (super admins managing a studio get all access)
    if (currentStudioId) {
      const base = `/admin/studios/${currentStudioId}`;
      return [
        { href: base,                     label: 'Dashboard',     icon: <Home className="h-[18px] w-[18px]" />,           match: (p) => p === base },
        { href: `${base}/inbox`,          label: 'Inbox',         icon: <MessagesSquare className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/inbox`) },
        { href: `${base}/pipeline`,       label: 'Pipeline',      icon: <GitBranch className="h-[18px] w-[18px]" />,      match: (p) => p.startsWith(`${base}/pipeline`) },
        { href: `${base}/campaigns`,      label: 'Campaigns',     icon: <Megaphone className="h-[18px] w-[18px]" />,      match: (p) => p.startsWith(`${base}/campaigns`) },
        { href: `${base}/leads`,          label: 'Leads',         icon: <Inbox className="h-[18px] w-[18px]" />,          match: (p) => p.startsWith(`${base}/leads`) },
        { href: `${base}/social-planner`, label: 'Social Planner',icon: <Sparkles className="h-[18px] w-[18px]" />,       match: (p) => p.startsWith(`${base}/social-planner`) },
        { href: `${base}/payments`,       label: 'Payments',      icon: <CreditCard className="h-[18px] w-[18px]" />,     match: (p) => p.startsWith(`${base}/payments`) },
        { href: `${base}/channels`,       label: 'Channels',      icon: <Plug className="h-[18px] w-[18px]" />,           match: (p) => p.startsWith(`${base}/channels`) },
        { href: `${base}/attendance`,     label: 'Attendance',    icon: <ClipboardCheck className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/attendance`) },
        { href: `${base}/knowledge-base`,  label: 'Knowledge Base', icon: <Database className="h-[18px] w-[18px]" />,      match: (p) => p.startsWith(`${base}/knowledge-base`) },
        { href: `${base}/decision-trees`, label: 'Decision Trees', icon: <Network className="h-[18px] w-[18px]" />,       match: (p) => p.startsWith(`${base}/decision-trees`) },
        { href: `${base}/templates`,      label: 'Templates',      icon: <MessageSquareText className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/templates`) },
        { href: `${base}/birthdays`,      label: 'Birthdays',      icon: <Cake className="h-[18px] w-[18px]" />,           match: (p) => p.startsWith(`${base}/birthdays`) },
        { href: `${base}/users`,          label: 'Users',          icon: <Users className="h-[18px] w-[18px]" />,          match: (p) => p.startsWith(`${base}/users`) },
        { href: `${base}/roles`,          label: 'Roles',          icon: <ShieldCheck className="h-[18px] w-[18px]" />,    match: (p) => p.startsWith(`${base}/roles`) },
        { href: `${base}/settings`,       label: 'Settings',       icon: <Settings className="h-[18px] w-[18px]" />,      match: (p) => p.startsWith(`${base}/settings`), onClick: onOpenSettings },
      ];
    }

    // Otherwise show top-level super admin nav
    return [
      {
        href: '/admin/studios',
        label: 'Studios',
        icon: <Building2 className="h-[18px] w-[18px]" />,
        match: (p) => p === '/admin' || p.startsWith('/admin/studios'),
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

  // Studio admin / studio staff nav
  const sid = me.studioId!;
  const base = `/admin/studios/${sid}`;
  const links: NavItem[] = [
    { href: base,                 label: 'Dashboard', icon: <Home className="h-[18px] w-[18px]" />,           match: (p) => p === base, permKey: 'dashboard' },
    { href: `${base}/inbox`,      label: 'Inbox',     icon: <MessagesSquare className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/inbox`), permKey: 'inbox' },
    { href: `${base}/pipeline`,   label: 'Pipeline',  icon: <GitBranch className="h-[18px] w-[18px]" />,   match: (p) => p.startsWith(`${base}/pipeline`), permKey: 'pipeline' },
    { href: `${base}/campaigns`,  label: 'Campaigns', icon: <Megaphone className="h-[18px] w-[18px]" />,      match: (p) => p.startsWith(`${base}/campaigns`), permKey: 'campaigns' },
    { href: `${base}/leads`,      label: 'Leads',     icon: <Inbox className="h-[18px] w-[18px]" />,          match: (p) => p.startsWith(`${base}/leads`), permKey: 'leads' },
  ];

  if (me.studio?.socialPlannerEnabled) {
    links.push({ href: `${base}/social-planner`, label: 'Social Planner', icon: <Sparkles className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/social-planner`), permKey: 'social-planner' });
  }

  links.push(
    { href: `${base}/payments`,   label: 'Payments',  icon: <CreditCard className="h-[18px] w-[18px]" />,     match: (p) => p.startsWith(`${base}/payments`), permKey: 'payments' },
    { href: `${base}/channels`,   label: 'Channels',  icon: <Plug className="h-[18px] w-[18px]" />,           match: (p) => p.startsWith(`${base}/channels`), permKey: 'channels' },
    { href: `${base}/knowledge-base`,  label: 'Knowledge Base', icon: <Database className="h-[18px] w-[18px]" />,  match: (p) => p.startsWith(`${base}/knowledge-base`), permKey: 'knowledge-base' },
    { href: `${base}/decision-trees`, label: 'Decision Trees', icon: <Network className="h-[18px] w-[18px]" />,  match: (p) => p.startsWith(`${base}/decision-trees`), permKey: 'decision-trees' },
    { href: `${base}/templates`,      label: 'Templates',      icon: <MessageSquareText className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/templates`), permKey: 'templates' },
    // No permKey: the backend's studio_staff permission catalog doesn't have
    // a 'birthdays' key yet (out of scope for this frontend-only change), so
    // leaving it unset keeps this tab visible to everyone rather than
    // silently hiding it from staff who can never satisfy an unknown key.
    { href: `${base}/birthdays`,      label: 'Birthdays',      icon: <Cake className="h-[18px] w-[18px]" />,           match: (p) => p.startsWith(`${base}/birthdays`) },
    { href: `${base}/settings`,       label: 'Settings',       icon: <Settings className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/settings`), onClick: onOpenSettings, permKey: 'settings' },
  );

  // Only studio_staff is ever filtered — super_admin/studio_admin (both
  // BypassesPermissionChecks server-side too) always get the full list.
  const visible = me.role === 'studio_staff' && me.permissions
    ? links.filter((l) => !l.permKey || me.permissions!.includes(l.permKey))
    : links;

  // Users/Roles management is never part of the permission catalog — only
  // the actual studio_admin sees these tabs, matching the backend's
  // RequireRole(studio_admin, super_admin) gate on those endpoints.
  if (me.role === 'studio_admin') {
    visible.push(
      { href: `${base}/users`, label: 'Users', icon: <Users className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/users`) },
      { href: `${base}/roles`, label: 'Roles', icon: <ShieldCheck className="h-[18px] w-[18px]" />, match: (p) => p.startsWith(`${base}/roles`) },
    );
  }

  return visible;
}

export function AppShell({ me, children }: { me: Me; children: ReactNode }) {
  const isStudio = (me.role === 'studio_admin' || me.role === 'studio_staff') && !!me.studio;
  const brand = isStudio ? me.studio!.brandColor : '#7c3aed';

  // All hooks must run unconditionally — keep them above the lockout branch.
  useIdleHeartbeat();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [globalToast, setGlobalToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Studio-admin is always scoped to their own studio; super-admin only has
  // one when they're currently browsing into a specific studio's pages.
  const activeStudioId = isStudio ? me.studioId! : pathname.match(/\/admin\/studios\/([^/]+)/)?.[1];

  const checkToast = () => {
    const raw = sessionStorage.getItem('studiox_toast');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        setGlobalToast(parsed);
        sessionStorage.removeItem('studiox_toast');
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

  useEffect(() => {
    const val = localStorage.getItem('sidebar-collapsed');
    if (val !== null) {
      setIsCollapsed(val === 'true');
    }
  }, []);

  const handleToggleSidebar = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('sidebar-collapsed', String(next));
      return next;
    });
  };

  // Auto-close the drawer on navigation.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Lock body scroll while the mobile drawer is open.
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [mobileOpen]);

  const themeStyle: CSSProperties = {
    ['--brand' as string]: brand,
    ['--brand-soft' as string]: withAlpha(brand, 0.08),
    ['--brand-softer' as string]: withAlpha(brand, 0.16),
    ['--brand-onbrand' as string]: '#ffffff',
  };

  // A teammate created with the default password: full-screen forced reset,
  // for any route. The backend also 403s every other studio-scoped/admin
  // endpoint with `password_reset_required` — this is the matching UX
  // wrapper. Checked before the inactive-studio lockout below since setting
  // your own password is a precondition of using the account at all.
  if (me.mustResetPassword) {
    return <ForcedPasswordResetScreen me={me} />;
  }

  // Studio-admin of an inactive studio: full-screen lockout. The backend
  // also 403s every studio-scoped endpoint with `studio_inactive`; this is
  // the matching UX wrapper. Super-admin always sees the normal shell.
  if (isStudio && me.studio!.active === false) {
    return <StudioInactiveScreen me={me} />;
  }

  // If the studio's payment is past due or canceled, block access to everything except settings.
  const isPastDueOrCanceled = isStudio && (me.studio!.subscriptionTier === 'past_due' || me.studio!.subscriptionTier === 'canceled');
  const showPastDueModal = isPastDueOrCanceled && !pathname.endsWith('/settings');

  return (
    <ThemeProvider me={me}>
    <div
      className="min-h-screen text-zinc-900 dark:text-zinc-100"
      style={themeStyle}
    >
      {showPastDueModal && <StudioPastDueModal me={me} />}
      {/* Mobile backdrop */}
      <div
        className={cn(
          'fixed inset-0 z-40 bg-neutral-950/40 backdrop-blur-md transition-opacity lg:hidden',
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={() => setMobileOpen(false)}
        aria-hidden
      />

      <div className="lg:flex lg:h-screen lg:items-stretch">
        <Sidebar
          me={me}
          pathname={pathname}
          mobileOpen={mobileOpen}
          onClose={() => setMobileOpen(false)}
          isCollapsed={isCollapsed}
          onToggle={handleToggleSidebar}
          onOpenSettings={() => setSettingsOpen(true)}
          settingsOpen={settingsOpen}
        />
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-card)] [.glass_&]:bg-transparent">
          <Topbar me={me} onMenuClick={() => setMobileOpen(true)} onOpenSettings={() => setSettingsOpen(true)} settingsOpen={settingsOpen} />
          <main
            ref={mainRef}
            onScroll={handleScroll}
            className={cn(
              "relative flex-1 overflow-y-auto",
              pathname.includes('/inbox') ? "p-0 overflow-hidden" : "px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
            )}
          >
            {children}
          </main>
          <PoweredByFooter />
        </div>
      </div>

      {activeStudioId && (
        <SettingsModal studioId={activeStudioId} open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      )}

      <EscalationToast studioId={activeStudioId} />

      {/* Custom Floating Toast Notification */}
      {globalToast && (
        <div className="fixed bottom-6 right-6 z-[9999] p-4 rounded-2xl border border-emerald-500/30 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-xl shadow-2xl flex items-center gap-3 animate-in slide-in-from-bottom-5 fade-in duration-300 min-w-[320px]">
          <div className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
            globalToast.type === 'success' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-red-500/10 text-red-500'
          }`}>
            {globalToast.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <AlertCircle className="w-5 h-5" />
            )}
          </div>
          <div className="flex-1">
            <p className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100">
              {globalToast.type === 'success' ? 'Success' : 'Error'}
            </p>
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 font-semibold mt-0.5">{globalToast.message}</p>
          </div>
          <button 
            onClick={() => setGlobalToast(null)} 
            className="text-zinc-400 hover:text-zinc-600 dark:hover:text-white p-1 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
    </ThemeProvider>
  );
}

// Small icon-only collapse/expand toggle, pinned beside the workspace name
// at the top of the sidebar — mirrors Attio's own panel-toggle icon next to
// its workspace switcher, replacing the old text-link version that used to
// sit at the very bottom of the sidebar.
function SidebarCollapseToggle({ isCollapsed, onToggle }: { isCollapsed: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="hidden shrink-0 rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-slate-100 hover:text-[var(--text-primary)] dark:hover:bg-white/5 lg:grid lg:place-items-center"
      title={isCollapsed ? 'Expand' : 'Collapse'}
    >
      {/* The actual panel/sidebar glyph Attio uses next to its workspace
          switcher — two rectangles split by a vertical divider — not a
          directional chevron. */}
      <PanelLeft className="h-4 w-4" />
    </button>
  );
}

function Sidebar({
  me,
  pathname,
  mobileOpen,
  onClose,
  isCollapsed,
  onToggle,
  onOpenSettings,
  settingsOpen,
}: {
  me: Me;
  pathname: string;
  mobileOpen: boolean;
  onClose: () => void;
  isCollapsed: boolean;
  onToggle: () => void;
  onOpenSettings: () => void;
  settingsOpen: boolean;
}) {
  const items = navItemsFor(me, pathname, onOpenSettings);
  const isStudio = (me.role === 'studio_admin' || me.role === 'studio_staff') && !!me.studio;
  const studio = isStudio ? me.studio! : null;
  const isSuperAdminInStudio = me.role === 'super_admin' && /\/admin\/studios\/[^/]+/.test(pathname);
  const { isGlass, isDark } = useTheme();

  const [logoError, setLogoError] = useState(false);
  useEffect(() => {
    setLogoError(false);
  }, [studio?.logoUrl]);

  // Section groups (set by navItemsFor for the super-admin top-level nav
  // only — see NavItem.section) can be collapsed/expanded independently;
  // the current page's section is never auto-collapsed away.
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  function toggleSection(section: string) {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  }

  // The sidebar is a plain, near-white panel with a hairline border —
  // pinned to Attio's own shipped UI (flat light chrome, one accent used
  // sparingly for the active-item indicator) rather than the previous
  // permanently-dark accent-tinted gradient. Nav text below is themed
  // dark-on-light to match; glass mode gets a lightly frosted version of
  // the same near-white surface instead of a dark blur.
  const sidebarSurfaceStyle: CSSProperties = isGlass
    ? {
        background: isDark ? 'rgba(16,17,18,0.72)' : 'rgba(255,255,255,0.72)',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        borderRight: isDark ? '2px solid rgba(255,255,255,0.09)' : '2px solid rgba(15,23,42,0.08)',
      }
    : {
        // Tracks the shared --bg-card/--border-default tokens (globals.css)
        // instead of a hardcoded white, so the sidebar follows dark mode too
        // — those tokens are the exact values measured off Attio's own
        // light/dark UI, not an approximation.
        background: 'var(--bg-card)',
        borderRight: '2px solid var(--border-default)',
      };

  return (
    <aside
      className={cn(
        // Mobile: fixed drawer that slides in from the left
        'fixed inset-y-0 left-0 z-50 flex w-72 flex-col overflow-hidden px-4 py-6 shadow-2xl transition-all duration-300',
        // Desktop: flush to the viewport's left/top/bottom edges — no
        // floating card, no gap, no corner radius, matching Attio's own
        // flat sidebar rather than the previous inset rounded-card look.
        'lg:relative lg:inset-y-0 lg:left-0 lg:z-auto lg:h-full lg:translate-x-0 lg:shadow-none lg:transition-[width,padding] lg:duration-200 lg:ease-out',
        'rounded-none',
        isCollapsed
          ? 'lg:w-[64px] lg:items-center lg:px-2'
          : 'lg:w-[240px] lg:items-stretch lg:px-4',
        mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
      )}
      style={sidebarSurfaceStyle}
      aria-label="Primary navigation"
    >
      {/* Mobile-only close button */}
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg text-[var(--text-secondary)] hover:bg-slate-100 hover:text-[var(--text-primary)] dark:hover:bg-white/5 lg:hidden"
        aria-label="Close menu"
        suppressHydrationWarning
      >
        <X className="h-4 w-4" />
      </button>

      {/* Brand block — the collapse toggle sits here now, beside the
          workspace name (Attio puts its panel-toggle icon right next to the
          "Basepoint" switcher at the very top, not as a text link at the
          bottom of the sidebar). */}
      {isStudio ? (
        <div className={cn(
          "mb-4 lg:mb-6 flex items-center lg:transition-all lg:duration-300 shrink-0",
          isCollapsed ? "lg:flex-col lg:gap-2" : "lg:flex-row lg:justify-between gap-3"
        )}>
          <div className={cn("flex min-w-0 items-center gap-3", isCollapsed && "lg:flex-col lg:gap-1")}>
            <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded bg-slate-900 text-sm font-bold text-white shadow-sm">
              {studio!.logoUrl && !logoError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={studio!.logoUrl} alt="" className="h-10 w-10 object-cover" onError={() => setLogoError(true)} />
              ) : (
                brandInitials(studio!.name)
              )}
            </div>
            <div className={cn(
              "min-w-0 lg:block lg:transition-all lg:duration-300",
              isCollapsed ? "lg:max-w-0 lg:overflow-hidden lg:opacity-0" : "lg:max-w-[11rem] lg:opacity-100"
            )}>
              <div className="truncate text-sm font-bold text-[var(--text-primary)]">
                {studio!.name}
              </div>
              <div className="truncate font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                /{studio!.slug}
              </div>
            </div>
          </div>
          <SidebarCollapseToggle isCollapsed={isCollapsed} onToggle={onToggle} />
        </div>
      ) : (
        <div className={cn(
          "mb-4 lg:mb-6 flex items-center lg:transition-all lg:duration-300 shrink-0",
          isCollapsed ? "lg:flex-col lg:gap-2" : "lg:flex-row lg:justify-between gap-3"
        )}>
          <div className={cn("flex min-w-0 items-center gap-3", isCollapsed && "lg:flex-col lg:gap-1")}>
            <img src="/logo.png" alt="1herosocial Logo" className="h-10 w-10 shrink-0 object-contain rounded shadow-sm" />
            <div className={cn(
              "min-w-0 lg:block lg:transition-all lg:duration-300",
              isCollapsed ? "lg:max-w-0 lg:overflow-hidden lg:opacity-0" : "lg:max-w-[11rem] lg:opacity-100"
            )}>
              <div className="truncate text-sm font-bold text-[var(--text-primary)]">
                1herosocial
              </div>
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Platform admin</div>
            </div>
          </div>
          <SidebarCollapseToggle isCollapsed={isCollapsed} onToggle={onToggle} />
        </div>
      )}

      {/* Quick Actions / ⌘K search — same trigger the top bar used to own,
          moved into the sidebar itself (Attio places its search box here,
          directly under the workspace switcher, not in the header row). */}
      <div className="mb-3 shrink-0">
        <CommandPaletteTrigger me={me} onOpenSettings={onOpenSettings} settingsOpen={settingsOpen} isCollapsed={isCollapsed} />
      </div>

      {/* Nav */}
      <nav className={cn(
        "flex flex-1 flex-col gap-0.5 overflow-y-auto lg:w-full",
        isCollapsed ? "no-scrollbar" : "scrollbar-thin scrollbar-thumb-slate-300 scrollbar-track-transparent",
        isCollapsed ? "lg:items-center" : "lg:items-stretch"
      )}>
        {isSuperAdminInStudio && (
          <Link
            href="/admin/studios"
            className={cn(
              'group flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] mb-1',
              isCollapsed ? 'lg:justify-center' : 'lg:justify-start',
            )}
            title="All Studios"
          >
            <ChevronLeft className="h-4 w-4 shrink-0 transition-transform group-hover:-translate-x-0.5" />
            <span className={cn(
              'lg:transition-all lg:duration-300',
              isCollapsed ? 'lg:max-w-0 lg:overflow-hidden lg:opacity-0' : 'lg:max-w-[10rem] lg:opacity-100'
            )}>All Studios</span>
          </Link>
        )}
        {items.map((item, idx) => {
          const active = item.onClick ? settingsOpen : item.match ? item.match(pathname) : pathname === item.href;
          // A section label renders above this item when its group differs
          // from the previous item's — only the super-admin top-level nav
          // sets `section`, so this is a no-op everywhere else. A collapsed
          // section hides its items, but never the currently-active one.
          const prevSection = idx > 0 ? items[idx - 1]?.section : undefined;
          const showSectionLabel = !!item.section && item.section !== prevSection && !isCollapsed;
          const sectionCollapsed = !!item.section && collapsedSections.has(item.section) && !active;

          const itemClassName = cn(
            'group relative flex h-[30px] w-full shrink-0 items-center gap-2 rounded-md px-2.5 text-[13px] transition-colors duration-150',
            active
              ? 'bg-slate-100 font-medium text-[var(--text-primary)] dark:bg-white/5'
              : 'font-medium text-[var(--text-secondary)] hover:bg-slate-50 hover:text-[var(--text-primary)] dark:hover:bg-white/5',
            isCollapsed ? 'lg:justify-center' : 'lg:justify-start',
          );
          const content = (
            <>
              {isCollapsed && active ? (
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-slate-100 text-[var(--text-primary)] dark:bg-white/5">
                  {item.icon}
                </span>
              ) : (
                <span className={cn('shrink-0 [&>svg]:h-4 [&>svg]:w-4', active ? 'text-[var(--text-primary)] opacity-80' : 'text-[var(--text-secondary)] opacity-70')}>
                  {item.icon}
                </span>
              )}
              <span className={cn(
                "truncate lg:block lg:transition-all lg:duration-300",
                isCollapsed ? "lg:max-w-0 lg:overflow-hidden lg:opacity-0" : "lg:max-w-[12rem] lg:opacity-100"
              )}>
                {item.label}
              </span>
            </>
          );
          // Collapsed rail: the label text is hidden (width collapsed to
          // 0), so a native title tooltip is the only way to see which
          // icon is which on hover.
          const node = item.onClick ? (
            <button key={item.href} type="button" onClick={item.onClick} className={itemClassName} title={isCollapsed ? item.label : undefined}>
              {content}
            </button>
          ) : (
            <Link key={item.href} href={item.href} className={itemClassName} title={isCollapsed ? item.label : undefined}>
              {content}
            </Link>
          );
          if (!showSectionLabel) {
            return sectionCollapsed ? null : node;
          }
          const thisSectionCollapsed = collapsedSections.has(item.section!) && !active;
          return (
            <div key={`group-${item.href}`} className="contents">
              <button
                type="button"
                onClick={() => toggleSection(item.section!)}
                className={cn('group/sec flex w-full items-center gap-1 rounded-lg px-3 pb-1 pt-0 text-left', idx > 0 && 'mt-3')}
              >
                {/* Chevron on the left, label in normal case — Attio's own
                    section headers ("Favorites", "Records") read as plain
                    small gray text with the collapse caret leading it, not
                    bold/uppercase/tracked-out with a trailing chevron. */}
                <ChevronDown
                  className={cn(
                    'h-3 w-3 shrink-0 text-[var(--text-secondary)] opacity-60 transition-transform duration-200',
                    thisSectionCollapsed && '-rotate-90',
                  )}
                />
                <span className="text-xs font-medium text-[var(--text-secondary)]">{item.section}</span>
              </button>
              {!thisSectionCollapsed && node}
            </div>
          );
        })}
      </nav>

    </aside>
  );
}

// Signed-in user card pinned at the bottom of the sidebar. Opens upward
// (the trigger sits at the bottom of the screen) with the account email,
// Settings, the real active-sessions page, the appearance picker (theme
// mode + accent color + chart-palette preference — see ThemeProvider.tsx),
// and sign out.
function SidebarUserMenu({
  me,
  isCollapsed,
  placement = 'up',
}: {
  me: Me;
  isCollapsed: boolean;
  // 'up': anchored at the bottom of the sidebar, opens upward (toward the
  // trigger's available space above it). 'down': anchored in the top bar's
  // right side, opens downward below the trigger instead.
  placement?: 'up' | 'down';
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function logout() {
    try {
      await api('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  // The dropdown is portaled to document.body (see below) so it can never be
  // clipped by an ancestor's overflow-hidden — the Inbox page's full-bleed
  // layout does exactly that to this menu when it's a normal in-flow
  // absolute child, cutting off the top of the panel. Position is computed
  // from the trigger's own rect instead of relying on a positioned ancestor.
  const triggerRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean } | null>(null);

  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const panelWidth = 288; // w-72
      const left = placement === 'down'
        ? Math.min(Math.max(8, rect.right - panelWidth), window.innerWidth - panelWidth - 8)
        : isCollapsed
        ? rect.right + 8
        : Math.max(8, rect.left);
      const openUp = placement !== 'down' && !isCollapsed;
      const top = placement === 'down'
        ? rect.bottom + 8
        : openUp
        ? rect.top - 8
        : rect.top;
      setMenuPos({ top, left, openUp });
    };
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, placement, isCollapsed]);

  return (
    <div ref={triggerRef} className={cn('relative', placement === 'down' ? 'w-auto' : 'w-full')}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800',
          placement === 'down' ? 'w-auto' : 'w-full',
          isCollapsed ? 'justify-center' : 'justify-start',
        )}
        suppressHydrationWarning
      >
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-900 text-sm font-extrabold text-white">
          {(me.email[0] ?? '').toUpperCase()}
        </div>
        {!isCollapsed && (
          <>
            <div className={cn('min-w-0', placement === 'down' ? 'hidden sm:block max-w-[9rem]' : 'flex-1')}>
              <div className="truncate text-xs font-bold text-zinc-900 dark:text-zinc-100">
                {me.email.split('@')[0]}
              </div>
              <div className="truncate text-[9px] font-black uppercase tracking-wider text-zinc-400">
                {me.role.replace('_', ' ')}
              </div>
            </div>
            <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-300', open && 'rotate-180')} />
          </>
        )}
      </button>

      {open && menuPos && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className={cn(
              'fixed z-50 w-72 animate-in overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900',
              '[.glass_&]:border-white/20 [.glass_&]:bg-white/70 [.glass_&]:backdrop-blur-2xl [.glass_&]:dark:border-white/10 [.glass_&]:dark:bg-zinc-900/70',
            )}
            style={{
              top: menuPos.top,
              left: menuPos.left,
              transform: menuPos.openUp ? 'translateY(-100%)' : undefined,
            }}
          >
            <div className="max-h-[80vh] overflow-y-auto thin-scrollbar">
              <div className="border-b border-zinc-100 p-4 dark:border-zinc-800">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-900 text-base font-bold text-white">
                    {(me.email[0] ?? '').toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold capitalize text-zinc-900 dark:text-zinc-100">{me.role.replace('_', ' ')}</div>
                    <div className="truncate text-xs text-zinc-500">{me.email}</div>
                  </div>
                </div>
              </div>

              <div className="border-b border-zinc-100 p-1 dark:border-zinc-800">
                <Link
                  href="/admin/settings"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-bold text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Settings className="h-4 w-4" />
                  Settings
                </Link>
                <Link
                  href="/admin/account/sessions"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-bold text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Active sessions
                </Link>
              </div>

              <div className="p-1">
                <button
                  onClick={logout}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-bold text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10"
                  suppressHydrationWarning
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              </div>
            </div>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}

function Topbar({
  me,
  onMenuClick,
  onOpenSettings,
  settingsOpen,
}: {
  me: Me;
  onMenuClick: () => void;
  onOpenSettings: () => void;
  settingsOpen: boolean;
}) {
  const pathname = usePathname();
  const { isGlass } = useTheme();

  // Determine page title & indicators dynamically based on route path
  let pageTitle = '';
  let pageIcon = null;
  let pageSubtitle = null;

  // Every page header icon shares one neutral slate tone — pinned to
  // Attio's own UI, where the header icon is plain gray regardless of
  // which page it is; color there is reserved for primary buttons/links,
  // never for chrome like this.
  const pageIconClass = 'h-[18px] w-[18px] text-slate-500 dark:text-slate-400';
  if (pathname.includes('/inbox')) {
    // Icon + title only — no Live/Stream badges, since the Inbox page's
    // own tab switcher (centered) and channel selector (next to the
    // profile menu) already fill the rest of this row.
    pageTitle = 'Inbox';
    pageIcon = <MessagesSquare className={pageIconClass} />;
  } else if (pathname.includes('/pipeline')) {
    pageTitle = 'Pipeline';
    pageIcon = <GitBranch className={pageIconClass} />;
  } else if (pathname.includes('/campaigns/new')) {
    pageTitle = 'Create Campaign';
    pageIcon = <Megaphone className={pageIconClass} />;
  } else if (pathname.includes('/campaigns/')) {
    pageTitle = 'Campaign Details';
    pageIcon = <Megaphone className={pageIconClass} />;
  } else if (pathname.includes('/campaigns')) {
    pageTitle = 'Campaigns';
    pageIcon = <Megaphone className={pageIconClass} />;
  } else if (pathname.includes('/leads')) {
    pageTitle = 'Leads';
    pageIcon = <Inbox className={pageIconClass} />;
  } else if (pathname.includes('/social-planner')) {
    pageTitle = 'Social Planner';
    pageIcon = <Sparkles className={pageIconClass} />;
  } else if (pathname.includes('/payments')) {
    pageTitle = 'Payments';
    pageIcon = <CreditCard className={pageIconClass} />;
  } else if (pathname.includes('/channels')) {
    pageTitle = 'Channels';
    pageIcon = <Plug className={pageIconClass} />;
  } else if (pathname.includes('/attendance')) {
    pageTitle = 'Attendance';
    pageIcon = <ClipboardCheck className={pageIconClass} />;
  } else if (pathname.includes('/knowledge-base')) {
    pageTitle = 'Knowledge Base';
    pageIcon = <Database className={pageIconClass} />;
  } else if (pathname.includes('/decision-trees')) {
    pageTitle = 'Decision Trees';
    pageIcon = <Network className={pageIconClass} />;
  } else if (pathname.includes('/llm-monitoring')) {
    pageTitle = 'LLM Monitor';
    pageIcon = <BarChart2 className={pageIconClass} />;
  } else if (pathname.includes('/eval-report')) {
    pageTitle = 'Eval Report';
    pageIcon = <ClipboardCheck className={pageIconClass} />;
  } else if (pathname.includes('/templates')) {
    pageTitle = 'Templates';
    pageIcon = <MessageSquareText className={pageIconClass} />;
  } else if (pathname.includes('/birthdays')) {
    pageTitle = 'Birthdays';
    pageIcon = <Cake className={pageIconClass} />;
  } else if (pathname.includes('/settings')) {
    pageTitle = 'Settings';
    pageIcon = <Settings className={pageIconClass} />;
  } else if (pathname === '/admin/studios' || pathname === '/admin') {
    pageTitle = 'Studios';
    pageIcon = <Building2 className={pageIconClass} />;
  } else if (pathname.includes('/analytics')) {
    pageTitle = 'Analytics';
    pageIcon = <TrendingUp className={pageIconClass} />;
  } else if (pathname.includes('/crm-integrations')) {
    pageTitle = 'CRM Integrations';
    pageIcon = <Link2 className={pageIconClass} />;
  } else {
    pageTitle = 'Dashboard';
    pageIcon = <Home className={pageIconClass} />;
  }
  // The per-studio dashboard's own header card (DashboardClient.tsx)
  // already shows the studio's name prominently, so the generic
  // "Dashboard" title here would just be a duplicate label above it.
  if (/^\/admin\/studios\/[^/]+\/?$/.test(pathname)) {
    pageTitle = '';
    pageIcon = null;
  }
  return (
    <header
      className={cn(
        'sticky top-0 z-20 flex h-14 items-center justify-between gap-2 px-3 sm:px-6 shrink-0',
        isGlass ? 'border-b border-white/10' : 'border-b border-zinc-100 bg-white dark:border-zinc-900 dark:bg-zinc-950',
      )}
      style={
        isGlass
          ? {
              // Fully opaque — a translucent tint let the page's mesh
              // background (radial gradients anchored at specific corners,
              // not uniform) bleed through unevenly across the header's
              // full width, reading as a left-to-right color fade instead
              // of one flat tint like the sidebar.
              background: 'color-mix(in srgb, var(--accent, #7c3aed) 14%, var(--bg-card))',
            }
          : undefined
      }
    >
      {/* Dead-centered portal target, independent of how wide the left and
          right groups are — used by the Inbox page's tab switcher so it
          sits in the true middle of the row instead of just being the next
          flex item after the icon. */}
      <div
        id="topbar-actions-center"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 empty:hidden [&>*]:pointer-events-auto"
      />

      {/* Mobile menu button */}
      <button
        type="button"
        onClick={onMenuClick}
        className="grid h-8 w-8 place-items-center rounded text-slate-700 hover:bg-slate-100 lg:hidden dark:text-slate-200 dark:hover:bg-slate-800 shrink-0"
        aria-label="Open menu"
        suppressHydrationWarning
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Dynamic page title & status badges — the one title shown for every
          route, in the same row as the profile menu on the right. Pages
          (e.g. Studios) no longer render their own duplicate hero title. */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {pageIcon && (
          <div className="hidden h-8 w-8 items-center justify-center rounded-lg bg-zinc-50 dark:bg-zinc-900 sm:flex">
            {pageIcon}
          </div>
        )}
        {pageTitle && (
          <h1 className="text-base sm:text-xl font-black tracking-tight text-zinc-900 dark:text-white whitespace-nowrap">
            {pageTitle}
          </h1>
        )}
        {pageSubtitle}
        {/* Left-side actions portal — used by the Inbox page's tab switcher
            and channel selector so they sit right after the icon instead of
            crowding the profile menu on the right. */}
        <div id="topbar-actions-left" className="flex min-w-0 items-center gap-2.5 empty:hidden [&_select]:max-w-[38vw] [&_select]:sm:max-w-none [&_select]:truncate" />
      </div>

      {/* The ⌘K search now lives as a visible box in the sidebar itself
          (Attio-style); this just keeps the title pinned left and the
          profile menu pinned right. */}
      <div className="flex-1" />

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Dynamic Page Header Actions Portal */}
        <div id="topbar-actions" className="flex items-center gap-2.5 empty:hidden [&_select]:max-w-[38vw] [&_select]:sm:max-w-none [&_select]:truncate" />

        <SidebarUserMenu me={me} isCollapsed={false} placement="down" />
      </div>
    </header>
  );
}

// Global Cmd/Ctrl+K search — jumps to any nav tab the signed-in user has
// access to (same list the sidebar renders, via navItemsFor). Mirrors the
// InfAIra Twin command palette referenced for this feature: a pill trigger
// with a keyboard-shortcut hint, opening a centered overlay with a search
// input, a filtered "Navigation" list, and arrow/enter/esc footer hints.
type PaletteResult =
  | { type: 'nav'; key: string; item: NavItem }
  | { type: 'studio'; key: string; studio: Studio };

function CommandPaletteTrigger({
  me,
  onOpenSettings,
  settingsOpen,
  hideButton = false,
  isCollapsed = false,
}: {
  me: Me;
  onOpenSettings: () => void;
  settingsOpen: boolean;
  // Keeps the ⌘K listener and modal working without showing the visible
  // trigger pill — used on pages (Inbox) that have their own controls
  // filling this row already.
  hideButton?: boolean;
  // Sidebar rail collapsed to icon-only width — shrinks the trigger to a
  // centered icon button, same treatment as the nav items above it.
  isCollapsed?: boolean;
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

  const allNavItems = navItemsFor(me, pathname, onOpenSettings);
  const q = query.trim().toLowerCase();
  const navMatches = q ? allNavItems.filter((i) => i.label.toLowerCase().includes(q)) : allNavItems;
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
    if (result.type === 'studio') {
      router.push(`/admin/studios/${result.studio.id}`);
    } else if (result.item.onClick) {
      result.item.onClick();
    } else {
      router.push(result.item.href);
    }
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
          title={isCollapsed ? 'Quick Actions' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-md bg-slate-100 text-left text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-200/70 dark:bg-white/5 dark:hover:bg-white/10',
            isCollapsed ? 'h-8 w-8 justify-center px-0' : 'h-8 w-full px-2.5',
          )}
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          {!isCollapsed && (
            <>
              <span className="flex-1 truncate">Quick Actions</span>
              <kbd className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-400 dark:border-white/10 dark:bg-white/10 dark:text-slate-300">
                ⌘K
              </kbd>
            </>
          )}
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
                placeholder="Search pages, dashboards, studios…"
                className="w-full bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-white"
              />
              <kbd className="shrink-0 rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-400 dark:border-zinc-700">esc</kbd>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {results.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-zinc-400">No matches.</p>
              ) : (
                <>
                  {navMatches.length > 0 && (
                    <div className="px-3 pb-1 pt-2 text-[10px] font-black uppercase tracking-[0.14em] text-zinc-400">Navigation</div>
                  )}
                  {results.map((result, idx) => {
                    const isHighlighted = idx === activeIndex;
                    const isFirstStudio = result.type === 'studio' && idx === navMatches.length;
                    const rowClass = cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition-colors',
                      isHighlighted
                        ? 'bg-[var(--accent-soft,rgba(124,58,237,0.12))] text-[var(--text-primary)]'
                        : 'text-zinc-600 dark:text-zinc-300',
                    );
                    return (
                      <div key={result.key} className="contents">
                        {isFirstStudio && (
                          <div className="px-3 pb-1 pt-3 text-[10px] font-black uppercase tracking-[0.14em] text-zinc-400">Studios</div>
                        )}
                        {result.type === 'nav' ? (
                          <button type="button" onClick={() => activate(result)} onMouseEnter={() => setActiveIndex(idx)} className={rowClass}>
                            <span className="shrink-0 text-zinc-400">{result.item.icon}</span>
                            <span className="flex-1 truncate">{result.item.label}</span>
                            {(result.item.onClick ? settingsOpen : result.item.match ? result.item.match(pathname) : pathname === result.item.href) && (
                              <span className="shrink-0 text-[10px] font-bold text-zinc-400">Current</span>
                            )}
                          </button>
                        ) : (
                          <button type="button" onClick={() => activate(result)} onMouseEnter={() => setActiveIndex(idx)} className={rowClass}>
                            <span className="shrink-0 text-zinc-400"><Building2 className="h-[18px] w-[18px]" /></span>
                            <span className="flex-1 truncate">{result.studio.name}</span>
                            <span className="shrink-0 font-mono text-[10px] font-bold text-zinc-400">/{result.studio.slug}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            <div className="flex items-center gap-4 border-t border-zinc-100 px-4 py-2 text-[10px] font-bold text-zinc-400 dark:border-zinc-800">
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

// Full-screen forced reset for an account still on its one-time temporary
// password (the random one emailed when the account was created). Reuses the
// existing change-password Server Action + endpoint, which needs the current
// password, so the user types the temporary one from the email plus the two
// new-password fields.
function ForcedPasswordResetScreen({ me }: { me: Me }) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!currentPassword) {
      setError('Enter the temporary password from your welcome email.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const res = await changeMyPassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (!res.ok) {
        setError((res.details && Object.values(res.details)[0]) || res.error);
        return;
      }
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    try {
      await api('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-slate-900/5 text-slate-500 dark:bg-slate-50/5 dark:text-slate-400">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-center text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Set your password
        </h1>
        <p className="mt-2 text-center text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          Welcome{me.username ? `, ${me.username}` : ''} — before you continue, choose a password only you know.
        </p>
        <form onSubmit={onSubmit} className="mt-8 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Temporary password</label>
            <Input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="From your welcome email"
              invalid={!!error}
              autoFocus
              autoComplete="current-password"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">New password</label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              invalid={!!error}
              autoComplete="new-password"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Confirm new password</label>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter the password above"
              invalid={!!error}
            />
          </div>
          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          <Button type="submit" className="w-full" disabled={saving} suppressHydrationWarning>
            {saving ? 'Saving…' : 'Set password and continue'}
          </Button>
        </form>
        <div className="mt-6 text-center">
          <Button variant="outline" onClick={logout} leftIcon={<LogOut className="h-4 w-4" />} suppressHydrationWarning>
            Sign out instead
          </Button>
        </div>
      </div>
    </main>
  );
}

// Full-screen lockout for studio-admins whose studio has been deactivated.
// Mirrors the backend 403 — they can sign out, but cannot navigate anywhere
// in the admin. Super-admins never see this (their AppShell branch skips it).
function StudioInactiveScreen({ me }: { me: Me }) {
  const router = useRouter();
  const studio = me.studio!;

  async function logout() {
    try {
      await api('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-slate-900/5 text-slate-500 dark:bg-slate-50/5 dark:text-slate-400">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {studio.name} is inactive
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          The platform admin has paused this studio. You can&rsquo;t access campaigns,
          leads, or settings until it&rsquo;s reactivated. Reach out to your platform
          admin if you think this is a mistake.
        </p>
        <div className="mt-8">
          <Button variant="outline" onClick={logout} leftIcon={<LogOut className="h-4 w-4" />} suppressHydrationWarning>
            Sign out
          </Button>
        </div>
      </div>
    </main>
  );
}

function StudioPastDueModal({ me }: { me: Me }) {
  const router = useRouter();
  const studio = me.studio!;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-md p-4 animate-in fade-in duration-300">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[28px] shadow-2xl p-8 text-center animate-in zoom-in-95 duration-300">
        <div className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-500 shadow-inner">
          <CreditCard className="h-8 w-8" />
        </div>
        <h2 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white mb-3">
          Subscription Paused
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-8">
          Your studio's subscription is either past due or canceled. Please update your billing details or select a new plan to restore access to the platform.
        </p>
        <div className="mt-8 flex justify-center gap-4">
          <Button 
            className="w-full h-12 text-sm font-bold shadow-lg"
            onClick={() => router.push(`/admin/studios/${me.studioId}/settings`)}
          >
            Manage Billing & Plans
          </Button>
        </div>
      </div>
    </div>
  );
}
