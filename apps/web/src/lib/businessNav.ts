// The business workspace's navigation: one list, one order, for every role (spec 37), in named groups (spec 49). Pure data and rules, so the
// sidebar and ⌘K (client) and the route guard and landing redirect (server) all agree on who sees what.
import {
  Cake, CalendarClock, ClipboardCheck, CreditCard, Database, GitBranch, Home, Inbox, Megaphone, MessageSquareText,
  MessagesSquare, Network, Plug, Send, Settings, ShieldCheck, TrendingUp, Users, type LucideIcon,
} from 'lucide-react';
import type { Me } from './types';

/** The sidebar's groups, in order (spec 49). '' has no label: the Dashboard sits alone at the top. */
export const BUSINESS_GROUPS = ['', 'Conversations', 'Sales', 'Marketing', 'AI and setup', 'Business'] as const;
export type BusinessGroup = (typeof BUSINESS_GROUPS)[number];

export interface BusinessNavItem {
  /** Path under /admin/studios/{id}; '' is the dashboard. */
  segment: string;
  label: string;
  group: BusinessGroup;
  icon: LucideIcon;
  /** The permission key a staff member needs (the catalog's key). Absent: not gated by the catalog. */
  permKey?: string;
  /** Team and Roles: business admin and super admin only, whatever the staff member's permissions. */
  adminOnly?: boolean;
  /** A longer name for the sidebar tooltip and ⌘K, when the short label alone isn't clear ("Templates (automatic messages)"). */
  hint?: string;
}

// Listed group by group, so the sidebar, ⌘K and "the first page this person can open" all follow one order.
export const BUSINESS_NAV: BusinessNavItem[] = [
  { group: '', segment: '', label: 'Dashboard', icon: Home, permKey: 'dashboard' },
  { group: 'Conversations', segment: 'inbox', label: 'Inbox', icon: MessagesSquare, permKey: 'inbox' },
  { group: 'Conversations', segment: 'broadcasts', label: 'Broadcasts', icon: Send, permKey: 'inbox' }, // same key as Inbox (spec 37)
  { group: 'Sales', segment: 'pipeline', label: 'Pipeline', icon: GitBranch, permKey: 'pipeline' },
  { group: 'Sales', segment: 'leads', label: 'Leads', icon: Inbox, permKey: 'leads' },
  { group: 'Sales', segment: 'campaigns', label: 'Campaigns', icon: Megaphone, permKey: 'campaigns' },
  { group: 'Sales', segment: 'kpi', label: 'Reports', hint: 'KPI dashboard (AI activity, broadcasts, conversions)', icon: TrendingUp, permKey: 'leads' },
  { group: 'Marketing', segment: 'social-planner', label: 'Social planner', icon: CalendarClock, permKey: 'social-planner' },
  // No permKey: the staff permission catalog has no 'birthdays' key (spec 37 asks to report this), so everyone sees it.
  { group: 'Marketing', segment: 'birthdays', label: 'Birthdays', icon: Cake },
  { group: 'AI and setup', segment: 'knowledge-base', label: 'Knowledge base', icon: Database, permKey: 'knowledge-base' },
  { group: 'AI and setup', segment: 'decision-trees', label: 'Decision trees', icon: Network, permKey: 'decision-trees' },
  { group: 'AI and setup', segment: 'templates', label: 'Templates', hint: 'Templates (automatic messages)', icon: MessageSquareText, permKey: 'templates' },
  { group: 'AI and setup', segment: 'channels', label: 'Channels', icon: Plug, permKey: 'channels' },
  { group: 'Business', segment: 'payments', label: 'Payments', icon: CreditCard, permKey: 'payments' },
  { group: 'Business', segment: 'attendance', label: 'Attendance', icon: ClipboardCheck },
  { group: 'Business', segment: 'users', label: 'Team', icon: Users, adminOnly: true },
  { group: 'Business', segment: 'roles', label: 'Roles', icon: ShieldCheck, adminOnly: true },
  { group: 'Business', segment: 'settings', label: 'Settings', icon: Settings, permKey: 'settings' },
];

const isStaff = (me: Me) => me.role === 'studio_staff';

/** Staff are filtered by their grants. A staff member whose `permissions` is null keeps today's behaviour: everything except adminOnly items. */
function canSee(me: Me, item: BusinessNavItem): boolean {
  if (item.adminOnly) return me.role !== 'studio_staff';
  if (isStaff(me) && me.permissions && item.permKey) return me.permissions.includes(item.permKey);
  return true;
}

function attendanceInNav(me: Me, crmSaysConnected?: boolean): boolean {
  if (me.role === 'super_admin') return !!crmSaysConnected;
  if (me.studio?.glofoxConnected !== true) return false;
  return !isStaff(me) || !me.permissions || me.permissions.includes('attendance');
}

/**
 * The sidebar for this user inside one business.
 * - Social planner: always for super admin; `socialPlannerEnabled` for business users (plus the key for staff).
 * - Attendance: only when the business has a Glofox connection. A super admin reads it from the CRM data (`opts`). A business
 *   user only gets it when the backend says so on their own record (`me.studio.glofoxConnected`, not sent yet: BACKEND-NEEDS.md §2.1);
 *   staff also need an `attendance` permission once the catalog has one. The page itself stays open by URL: the API decides there.
 */
export function businessNav(me: Me, opts: { glofoxConnected?: boolean } = {}): BusinessNavItem[] {
  return BUSINESS_NAV.filter((item) => {
    if (item.segment === 'social-planner' && me.role !== 'super_admin' && !me.studio?.socialPlannerEnabled) return false;
    if (item.segment === 'attendance' && !attendanceInNav(me, opts.glofoxConnected)) return false;
    return canSee(me, item);
  });
}

export const businessHref = (studioId: string, item: BusinessNavItem) =>
  `/admin/studios/${studioId}${item.segment ? `/${item.segment}` : ''}`;

/** Where a business user should land: the dashboard, or the first page they can open. Null: they can open nothing. */
export function landingHref(me: Me): string | null {
  if (!me.studioId) return null;
  const first = businessNav(me)[0];
  return first ? businessHref(me.studioId, first) : null;
}

/**
 * Route guard for /admin/studios/{id}/{segment…}. Returns the section's name when this user must not open it.
 * Only staff and Team/Roles are ever refused; business admins and super admins bypass the permission catalog.
 */
export function deniedSection(me: Me, pathname: string): string | null {
  const segment = pathname.match(/^\/admin\/studios\/[^/]+\/?([^/?#]*)/)?.[1];
  if (segment === undefined) return null; // not a business's page (someone's own account pages, say): no section to refuse
  const item = BUSINESS_NAV.find((i) => i.segment === segment);
  if (!item) return null;
  return canSee(me, item) ? null : item.label;
}

/** The section's name for a path, for "You don't have access to {Section}". */
export function sectionLabel(pathname: string): string {
  const segment = pathname.match(/^\/admin\/studios\/[^/]+\/?([^/?#]*)/)?.[1] ?? '';
  return BUSINESS_NAV.find((i) => i.segment === segment)?.label ?? 'this page';
}

export type Lockout = 'password' | 'paused' | 'billing';
export const LOCKOUT_TITLES: Record<Lockout, string> = { password: 'Set your password', paused: 'Business paused', billing: 'Subscription' };

/**
 * Which full-screen state replaces the shell (spec 37), if any. The order matters: a forced password reset beats everything
 * (any role); then a paused business; then a billing problem, except on Settings → Billing, which stays open so the admin can fix it.
 * Super admins never get the paused or billing screens.
 */
export function lockoutFor(me: Me, pathname: string): Lockout | null {
  if (me.mustResetPassword) return 'password';
  if (pathname.startsWith('/admin/2fa-setup')) return null;
  if (me.role === 'super_admin' || !me.studio) return null;
  if (me.studio.active === false) return 'paused';
  const tier = me.studio.subscriptionTier;
  if ((tier === 'past_due' || tier === 'canceled') && !pathname.startsWith(`/admin/studios/${me.studioId}/settings/billing`)) return 'billing';
  return null;
}

/** The business section a path belongs to ("Leads"), for browser-tab titles. Templates reads "Automatic messages" and the Follow-ups tab "Follow-ups" (specs 30 and 28). */
export function pageLabel(pathname: string): string {
  const segment = pathname.match(/^\/admin\/studios\/[^/]+\/?([^/?#]*)/)?.[1] ?? '';
  if (segment === 'templates') return 'Automatic messages';
  if (segment === 'decision-trees' && /\/decision-trees\/follow-ups(\/|$)/.test(pathname)) return 'Follow-ups';
  return BUSINESS_NAV.find((i) => i.segment === segment)?.label ?? '';
}
