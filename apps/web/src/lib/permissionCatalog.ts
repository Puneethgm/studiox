// The one place that turns a permission key ("knowledge-base") into the label people read ("Knowledge base").
// The labels belong to the API's catalog (GET /api/v1/permissions → { permissions: [{ key, label }] }); the Roles page and the Team page's
// "What this role can see" chips both go through here, so a role reads the same wherever it is shown.
import type { Permission } from './types';

/** "knowledge-base" → "Knowledge base". Only for a key the catalog doesn't list (never the normal case). */
export function keyLabel(key: string): string {
  const words = key.split('-').filter(Boolean).join(' ');
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
}

/** "Social Planner" → "Social planner": the API's labels are Title Case, the sidebar and this redesign are sentence case. */
export const sentenceCase = (label: string): string => (label ? label[0]!.toUpperCase() + label.slice(1).toLowerCase() : label);

/** The catalog's label for a key (in sentence case), or a readable form of the key itself when the catalog doesn't know it. */
export function permissionLabel(catalog: Permission[], key: string): string {
  const label = catalog.find((p) => p.key === key)?.label;
  return label ? sentenceCase(label) : keyLabel(key);
}

/** The labels for a role's keys, in the role's own order. */
export function permissionLabels(catalog: Permission[], keys: string[]): string[] {
  return keys.map((key) => permissionLabel(catalog, key));
}

// ───────── What each section opens (the Roles page's checkbox list) ─────────

export interface PermissionSection { key: string; label: string; description: string }

// One line per section, written from the sidebar (lib/businessNav.ts), in the sidebar's order. The labels here are the demo catalog's: they
// are only used when GET /api/v1/permissions can't be read; otherwise the API's own label wins. Broadcasts has no key of its own: it
// opens with Inbox.
const SECTIONS: [key: string, label: string, description: string][] = [
  ['dashboard', 'Dashboard', 'See the business overview and key numbers'],
  ['inbox', 'Inbox', 'Read and reply to conversations, and send broadcasts'],
  ['pipeline', 'Pipeline', 'See leads by stage and move them along'],
  ['campaigns', 'Campaigns', 'Create campaigns and share their links'],
  ['leads', 'Leads', 'See leads, edit their details and import more'],
  ['social-planner', 'Social planner', 'Plan and publish social posts'],
  ['payments', 'Payments', 'See payments and Stripe settings'],
  ['channels', 'Channels', 'Connect and manage messaging channels'],
  ['knowledge-base', 'Knowledge base', 'Edit what the assistant knows about the business'],
  ['decision-trees', 'Decision trees', 'Build the question flows the assistant follows'],
  ['templates', 'Templates', 'Edit automatic messages such as confirmations'],
  ['settings', 'Settings', 'Change business details, hours, plans and billing'],
];
// Birthdays has no key today (everyone sees it). If the backend adds one, it lists with this line.
const EXTRA_DESCRIPTIONS: Record<string, string> = {
  birthdays: 'See upcoming birthdays and approve birthday messages',
  attendance: 'See customer visits synced from Glofox',
};

/**
 * The sections a role can grant, in sidebar order: the API's catalog (labels from the API) when it was read, else the static list.
 * A key the app doesn't know yet keeps the API's label with no description, after the known ones.
 */
export function permissionSections(catalog: Permission[]): PermissionSection[] {
  const known = new Map(SECTIONS.map(([key, label, description]) => [key, { key, label, description }]));
  const list: PermissionSection[] = catalog.length > 0
    ? catalog.map((p) => ({ key: p.key, label: sentenceCase(p.label), description: known.get(p.key)?.description ?? EXTRA_DESCRIPTIONS[p.key] ?? '' }))
    : [...known.values()];
  const rank = (key: string) => { const i = SECTIONS.findIndex(([k]) => k === key); return i < 0 ? SECTIONS.length : i; };
  return list.sort((a, b) => rank(a.key) - rank(b.key));
}
