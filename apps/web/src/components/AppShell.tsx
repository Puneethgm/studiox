'use client';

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
  ChevronRight,
  HelpCircle,
  Sun,
  Moon,
  CheckCircle2,
  AlertCircle,
  Zap,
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
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SettingsModal } from '@/app/admin/studios/[studioId]/settings/SettingsModal';
import { EscalationToast } from '@/components/EscalationToast';
import { changeMyPassword } from '@/app/admin/studios/[studioId]/settings/actions';
import { api } from '@/lib/api';
import { brandInitials, withAlpha } from '@/lib/color';
import { cn } from '@/lib/cn';
import { useIdleHeartbeat } from '@/lib/useIdleHeartbeat';
import type { Me } from '@/lib/types';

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
      },
      {
        href: '/admin/analytics',
        label: 'Analytics',
        icon: <TrendingUp className="h-[18px] w-[18px]" />,
        match: (p) => p.startsWith('/admin/analytics'),
      },
      {
        href: '/admin/payments',
        label: 'Payments',
        icon: <CreditCard className="h-[18px] w-[18px]" />,
        match: (p) => p.startsWith('/admin/payments'),
      },
      {
        href: '/admin/llm-monitoring',
        label: 'LLM Monitor',
        icon: <BarChart2 className="h-[18px] w-[18px]" />,
        match: (p) => p.startsWith('/admin/llm-monitoring'),
      },
      {
        href: '/admin/eval-report',
        label: 'Eval Report',
        icon: <ClipboardCheck className="h-[18px] w-[18px]" />,
        match: (p) => p.startsWith('/admin/eval-report'),
      },
      {
        href: '/admin/crm-integrations',
        label: 'CRM Integrations',
        icon: <Link2 className="h-[18px] w-[18px]" />,
        match: (p) => p.startsWith('/admin/crm-integrations'),
      },
      {
        href: '/admin/settings',
        label: 'Settings',
        icon: <Settings className="h-[18px] w-[18px]" />,
        match: (p) => p.startsWith('/admin/settings'),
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

      <div className="lg:flex lg:h-screen lg:gap-0 lg:p-0">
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
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white dark:bg-zinc-950">
          <Topbar me={me} scrolled={scrolled} onMenuClick={() => setMobileOpen(true)} />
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

  const [logoError, setLogoError] = useState(false);
  useEffect(() => {
    setLogoError(false);
  }, [studio?.logoUrl]);

  return (
    <aside
      className={cn(
        // Mobile: fixed drawer that slides in from the left
        'fixed inset-y-0 left-0 z-50 flex w-72 flex-col overflow-hidden border-r border-zinc-200 bg-white px-4 py-6 transition-all duration-300 dark:border-zinc-800 dark:bg-zinc-950',
        // Desktop: sticky in flow, always visible
        'lg:relative lg:inset-y-0 lg:left-0 lg:z-auto lg:h-full lg:translate-x-0 lg:border-r lg:border-zinc-200 lg:bg-[#f8f9fa] lg:dark:bg-zinc-900 lg:dark:border-zinc-800 lg:shadow-none lg:rounded-none lg:transition-[width,padding] lg:duration-300 lg:ease-out',
        isCollapsed 
          ? 'lg:w-20 lg:items-center lg:px-2' 
          : 'lg:w-64 lg:items-stretch lg:px-4',
        mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
      )}
      aria-label="Primary navigation"
    >
      {/* Mobile-only close button */}
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:hover:bg-slate-800 dark:hover:text-slate-100"
        aria-label="Close menu"
        suppressHydrationWarning
      >
        <X className="h-4 w-4" />
      </button>

      {/* Brand block */}
      {isStudio ? (
        <div className={cn(
          "mb-4 lg:mb-6 flex items-center gap-3 lg:transition-all lg:duration-300 shrink-0",
          isCollapsed ? "lg:flex-col lg:gap-1" : "lg:flex-row lg:gap-3"
        )}>
          <div
            className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded text-sm font-bold text-white shadow-sm"
            style={{ background: studio!.brandColor }}
          >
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
            <div className="truncate text-sm font-bold text-zinc-900 dark:text-zinc-100">
              {studio!.name}
            </div>
            <div className="truncate font-mono text-[10px] font-medium text-zinc-500">
              /{studio!.slug}
            </div>
          </div>
        </div>
      ) : (
        <div className={cn(
          "mb-4 lg:mb-6 flex items-center gap-3 lg:transition-all lg:duration-300 shrink-0",
          isCollapsed ? "lg:flex-col lg:gap-1" : "lg:flex-row lg:gap-3"
        )}>
          <img src="/logo.png" alt="1herosocial.ai Logo" className="h-10 w-10 shrink-0 object-contain rounded shadow-sm" />
          <div className={cn(
            "min-w-0 lg:block lg:transition-all lg:duration-300",
            isCollapsed ? "lg:max-w-0 lg:overflow-hidden lg:opacity-0" : "lg:max-w-[11rem] lg:opacity-100"
          )}>
            <div className="truncate text-sm font-bold text-zinc-900 dark:text-zinc-100">
              1herosocial.ai
            </div>
            <div className="text-[10px] font-medium text-zinc-500">Platform admin</div>
          </div>
        </div>
      )}

      {/* Nav */}
      <nav className={cn(
        "flex flex-1 flex-col gap-1 overflow-y-auto lg:w-full",
        "scrollbar-thin scrollbar-thumb-zinc-200 scrollbar-track-transparent dark:scrollbar-thumb-zinc-700",
        isCollapsed ? "lg:items-center" : "lg:items-stretch"
      )}>
        {isSuperAdminInStudio && (
          <Link
            href="/admin/studios"
            className={cn(
              'group flex animate-in items-center gap-2 rounded px-3 py-2 text-xs font-semibold text-zinc-400 transition-colors hover:bg-zinc-105 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300 mb-1',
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
          const itemClassName = cn(
            'group flex w-full animate-in items-center gap-3 rounded px-3 py-2 text-sm font-semibold transition-colors duration-200',
            active
              ? 'text-white'
              : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
            isCollapsed ? 'lg:justify-center' : 'lg:justify-start',
          );
          const itemStyle = {
            animationDelay: `${150 + idx * 50}ms`,
            ...(active ? { background: 'var(--brand)' } : {}),
          };
          const content = (
            <>
              <span className={cn('shrink-0 transition-transform duration-300 group-hover:scale-110', active && '[&>svg]:stroke-[2.5]')}>
                {item.icon}
              </span>
              <span className={cn(
                "truncate lg:block lg:transition-all lg:duration-300",
                isCollapsed ? "lg:max-w-0 lg:overflow-hidden lg:opacity-0" : "lg:max-w-[12rem] lg:opacity-100"
              )}>
                {item.label}
              </span>
            </>
          );
          if (item.onClick) {
            return (
              <button key={item.href} type="button" onClick={item.onClick} className={itemClassName} style={itemStyle}>
                {content}
              </button>
            );
          }
          return (
            <Link key={item.href} href={item.href} className={itemClassName} style={itemStyle}>
              {content}
            </Link>
          );
        })}
      </nav>

      {/* Sidebar Footer Controls */}
      <div className="mt-auto hidden lg:flex items-center justify-center w-full pt-4 border-t border-zinc-200 dark:border-zinc-800 shrink-0">
        <button
          type="button"
          onClick={onToggle}
          className="flex h-8 w-8 items-center justify-center rounded border border-zinc-200 bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:border-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-white transition-colors"
          title={isCollapsed ? "Expand" : "Collapse"}
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
      </div>
    </aside>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const isDark = document.documentElement.classList.contains('dark');
    setTheme(isDark ? 'dark' : 'light');
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  };

  return (
    <button
      onClick={toggleTheme}
      className="grid h-8 w-8 place-items-center rounded border border-zinc-200 bg-white dark:bg-zinc-900 dark:border-zinc-800 text-zinc-500 hover:text-zinc-850 dark:text-zinc-400 dark:hover:text-white transition-all duration-305 shadow-sm shrink-0"
      aria-label="Toggle theme"
      title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
    >
      {theme === 'light' ? (
        <Moon className="h-4 w-4" />
      ) : (
        <Sun className="h-4 w-4" />
      )}
    </button>
  );
}

function Topbar({
  me,
  scrolled,
  onMenuClick,
}: {
  me: Me;
  scrolled: boolean;
  onMenuClick: () => void;
}) {
  const pathname = usePathname();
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

  // Determine page title & indicators dynamically based on route path
  let pageTitle = '';
  let pageIcon = null;
  let pageSubtitle = null;

  if (pathname.includes('/inbox')) {
    pageTitle = 'Inbox';
    pageIcon = <MessagesSquare className="h-[18px] w-[18px] text-blue-600 dark:text-blue-400" />;
    pageSubtitle = (
      <div className="hidden items-center gap-2 sm:flex">
        <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
          </span>
          Live
        </div>
        <div className="flex items-center gap-1.5 rounded-full bg-violet-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-violet-600 dark:text-violet-400">
          <Zap className="h-3 w-3" />
          Stream
        </div>
      </div>
    );
  } else if (pathname.includes('/pipeline')) {
    pageTitle = 'Pipeline';
    pageIcon = <GitBranch className="h-[18px] w-[18px] text-violet-600 dark:text-violet-400" />;
  } else if (pathname.includes('/campaigns/new')) {
    pageTitle = 'Create Campaign';
    pageIcon = <Megaphone className="h-[18px] w-[18px] text-pink-550 dark:text-pink-400" />;
  } else if (pathname.includes('/campaigns/')) {
    pageTitle = 'Campaign Details';
    pageIcon = <Megaphone className="h-[18px] w-[18px] text-pink-550 dark:text-pink-400" />;
  } else if (pathname.includes('/campaigns')) {
    pageTitle = 'Campaigns';
    pageIcon = <Megaphone className="h-[18px] w-[18px] text-pink-550 dark:text-pink-400" />;
  } else if (pathname.includes('/leads')) {
    pageTitle = 'Leads';
    pageIcon = <Inbox className="h-[18px] w-[18px] text-emerald-500" />;
  } else if (pathname.includes('/social-planner')) {
    pageTitle = 'Social Planner';
    pageIcon = <Sparkles className="h-[18px] w-[18px] text-amber-500" />;
  } else if (pathname.includes('/payments')) {
    pageTitle = 'Payments';
    pageIcon = <CreditCard className="h-[18px] w-[18px] text-violet-500" />;
  } else if (pathname.includes('/channels')) {
    pageTitle = 'Channels';
    pageIcon = <Plug className="h-[18px] w-[18px] text-teal-500" />;
  } else if (pathname.includes('/attendance')) {
    pageTitle = 'Attendance';
    pageIcon = <ClipboardCheck className="h-[18px] w-[18px] text-teal-500" />;
  } else if (pathname.includes('/knowledge-base')) {
    pageTitle = 'Knowledge Base';
    pageIcon = <Database className="h-[18px] w-[18px] text-indigo-500" />;
  } else if (pathname.includes('/decision-trees')) {
    pageTitle = 'Decision Trees';
    pageIcon = <Network className="h-[18px] w-[18px] text-violet-500" />;
  } else if (pathname.includes('/llm-monitoring')) {
    pageTitle = 'LLM Monitor';
    pageIcon = <BarChart2 className="h-[18px] w-[18px] text-violet-500" />;
  } else if (pathname.includes('/eval-report')) {
    pageTitle = 'Eval Report';
    pageIcon = <ClipboardCheck className="h-[18px] w-[18px] text-emerald-500" />;
  } else if (pathname.includes('/templates')) {
    pageTitle = 'Templates';
    pageIcon = <MessageSquareText className="h-[18px] w-[18px] text-brand-500" />;
  } else if (pathname.includes('/birthdays')) {
    pageTitle = 'Birthdays';
    pageIcon = <Cake className="h-[18px] w-[18px] text-brand-500" />;
  } else if (pathname.includes('/settings')) {
    pageTitle = 'Settings';
    pageIcon = <Settings className="h-[18px] w-[18px] text-slate-500" />;
  } else if (pathname === '/admin/studios' || pathname === '/admin') {
    pageTitle = 'Studios';
    pageIcon = <Building2 className="h-[18px] w-[18px] text-brand-500" style={{ color: `var(--brand)` }} />;
  } else {
    pageTitle = 'Dashboard';
    pageIcon = <Home className="h-[18px] w-[18px] text-slate-600 dark:text-slate-400" />;
  }
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 sm:px-6 dark:border-zinc-800 dark:bg-zinc-950 shrink-0">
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

      {/* Dynamic Page Header Title & Status Badges */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {pageIcon && (
          <div className="hidden h-8 w-8 items-center justify-center rounded border border-zinc-200 bg-zinc-50 dark:bg-zinc-900 dark:border-zinc-800 sm:flex">
            {pageIcon}
          </div>
        )}
        {pageTitle && (
          <h1 className="text-sm sm:text-base font-black tracking-tight text-zinc-900 dark:text-white whitespace-nowrap">
            {pageTitle}
          </h1>
        )}
        {pageSubtitle}
      </div>

      {/* Spacer to push controls to the right */}
      <div className="mr-auto" />

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Dynamic Page Header Actions Portal */}
        <div id="topbar-actions" className="flex items-center gap-2.5 empty:hidden [&_select]:max-w-[38vw] [&_select]:sm:max-w-none [&_select]:truncate" />

        {/* Theme Toggle Button */}
        <ThemeToggle />

        <div className="relative">
          <button
            onClick={() => setOpen(!open)}
            className="flex items-center gap-3 rounded p-1 pr-3 transition-all duration-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            suppressHydrationWarning
          >
            <div 
              className="grid h-8 w-8 place-items-center rounded text-sm font-extrabold text-white"
              style={{
                background: `var(--brand, #7c3aed)`,
              }}
            >
              {(me.email[0] ?? '').toUpperCase()}
            </div>
            <div className="hidden flex-col items-start sm:flex">
              <span className="max-w-[150px] truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                {me.email.split('@')[0]}
              </span>
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-505">
                {me.role.replace('_', ' ')}
              </span>
            </div>
            <Menu className={cn("h-4 w-4 text-slate-400 transition-transform duration-300", open && "rotate-90")} />
          </button>

          {open && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
              <div className="absolute right-0 top-full mt-2 w-64 animate-in overflow-hidden rounded border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900 z-20">
                <div className="border-b border-zinc-200 p-4 dark:border-zinc-800">
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 place-items-center rounded bg-brand-500 text-base font-bold text-white">
                      {(me.email[0] ?? '').toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">{me.email.split('@')[0]}</div>
                      <div className="truncate text-xs text-slate-500">{me.email}</div>
                    </div>
                  </div>
                </div>
                <div className="p-1">
                  <Link
                    href="/admin/account/sessions"
                    onClick={() => setOpen(false)}
                    className="flex w-full items-center gap-3 rounded px-4 py-2.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Active sessions
                  </Link>
                  <button
                    onClick={logout}
                    className="flex w-full items-center gap-3 rounded px-4 py-2.5 text-xs font-bold text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10"
                    suppressHydrationWarning
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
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
