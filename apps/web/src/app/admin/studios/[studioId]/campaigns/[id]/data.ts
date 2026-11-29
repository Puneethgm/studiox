// Pure logic for Campaign detail (screen 20): the stage counts, the labels and what the edit sheet sends. Self-check: data.check.ts.
import { campaignSlug } from '../new/data';
import type { Campaign, Lead, LeadStatus } from '@/lib/types';

/** The order of the bar and the legend. */
export const STAGES: LeadStatus[] = ['new', 'contacted', 'trial_booked', 'member', 'paused', 'dropped'];
export type StageCounts = Record<LeadStatus, number>;
export interface CampaignLeads { total: number; counts: StageCounts; recent: Lead[] }

export const stageTitle = (total: number) => (total === 1 ? 'Where this 1 lead is' : `Where these ${total} leads are`);
export const memberPercent = (members: number, total: number) => (total > 0 ? Math.round((members / total) * 100) : 0);

/** "…/l/{business}/{campaign}": the short form of the public link. */
export const shortLink = (studioSlug: string, slug: string) => `…/l/${studioSlug}/${slug}`;

export const personName = (l: Pick<Lead, 'name' | 'firstName' | 'lastName' | 'phone'>) =>
  l.name?.trim() || [l.firstName, l.lastName].map((x) => x?.trim()).filter(Boolean).join(' ') || l.phone?.trim() || 'Unknown visitor';

export const samePlans = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export interface Details { name: string; slug: string; description: string }

/** Only what differs from the saved campaign: the body of the PATCH. Trimmed the way it will be saved, so spaces alone change nothing. */
export function changedDetails(saved: Pick<Campaign, 'name' | 'slug' | 'description'>, draft: Details): Partial<Details> {
  const out: Partial<Details> = {};
  if (draft.name.trim() !== saved.name.trim()) out.name = draft.name.trim();
  // An untouched link is never re-made: an older slug may not follow today's rules.
  if (draft.slug !== saved.slug) { const slug = campaignSlug(draft.slug); if (slug !== saved.slug) out.slug = slug; }
  if (draft.description !== (saved.description ?? '')) out.description = draft.description;
  return out;
}

export type DetailErrors = Partial<Record<keyof Details, string>>;

/** Checked before any request. A link that is being changed can't be left empty. */
export function detailErrors(changes: Partial<Details>): DetailErrors {
  const out: DetailErrors = {};
  if (changes.name === '') out.name = 'Enter a campaign name';
  if (changes.slug === '') out.slug = 'Enter a link';
  return out;
}
