// Pure logic for the business Campaigns list (no React): the summary line and the Social column. Self-check: data.check.ts.
// Filtering, sorting, paging and the URL rules are the super-admin page's (src/app/admin/campaigns/data.ts).

import type { BrandName } from '@/components/site/BrandLogo';
import { sortCampaigns } from '@/app/admin/campaigns/data';
import type { Campaign } from '@/lib/types';

/** Totals for the line under the top bar, from the full list. `top` = the campaign with the most leads (none when nobody has a lead). */
export function summarizeCampaigns(list: Campaign[]) {
  const top = sortCampaigns(list, 'leads')[0];
  return {
    total: list.length,
    active: list.filter((c) => c.active).length,
    leads: list.reduce((n, c) => n + (c.leadCount ?? 0), 0),
    top: top && (top.leadCount ?? 0) > 0 ? top : null,
  };
}

/** What the Social column shows for one campaign: the platforms it has posts on, and when (Next = soonest scheduled; else Last = latest published). */
export interface Social { brands: BrandName[]; when: { kind: 'Next' | 'Last'; at: string } | null }

const BRAND_ORDER: BrandName[] = ['Instagram', 'Facebook', 'X', 'Google Ads'];
const BRAND: Record<string, BrandName> = { instagram: 'Instagram', facebook: 'Facebook', x: 'X', twitter: 'X', 'x (twitter)': 'X', 'google ads': 'Google Ads' };

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Social posts → one `Social` per campaign id. The posts endpoint is read loosely (any row shape, anything that isn't a post is skipped).
 * Which campaign a post belongs to, best evidence first:
 *   1. `campaignId`, if the post carries one (the API doesn't today: then it is skipped);
 *   2. `campaignShareUrl`, the campaign's own link that the Social planner saves with every post (survives a rename);
 *   3. the campaign NAME (`campaignName`, else `campaign`), the only link older posts have. Two campaigns with the same name share posts.
 * Drafts and failed posts count for the logos but never for the date.
 */
export function socialByCampaign(campaigns: Campaign[], posts: unknown[]): Record<string, Social> {
  const ids = new Set(campaigns.map((c) => c.id));
  const byUrl = new Map(campaigns.filter((c) => c.shareUrl).map((c) => [c.shareUrl, c.id] as const));
  const acc: Record<string, { brands: Set<BrandName>; next: number; last: number }> = {};

  for (const raw of posts) {
    const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const id = str(p.campaignId), url = str(p.campaignShareUrl), name = str(p.campaignName) || str(p.campaign);
    const hits = id ? (ids.has(id) ? [id] : [])
      : byUrl.has(url) ? [byUrl.get(url)!]
      : name ? campaigns.filter((c) => c.name === name).map((c) => c.id) : [];
    const brand = BRAND[str(p.platform).toLowerCase()];
    const at = Date.parse(str(p.scheduledAt) || str(p.scheduledTime));
    const status = str(p.status);
    for (const cid of hits) {
      const s = (acc[cid] ??= { brands: new Set(), next: Infinity, last: -Infinity });
      if (brand) s.brands.add(brand);
      if (!Number.isNaN(at) && status === 'scheduled') s.next = Math.min(s.next, at);
      if (!Number.isNaN(at) && status === 'published') s.last = Math.max(s.last, at);
    }
  }

  return Object.fromEntries(Object.entries(acc).map(([cid, s]) => [cid, {
    brands: BRAND_ORDER.filter((b) => s.brands.has(b)),
    when: s.next !== Infinity ? { kind: 'Next', at: new Date(s.next).toISOString() }
      : s.last !== -Infinity ? { kind: 'Last', at: new Date(s.last).toISOString() } : null,
  } satisfies Social]));
}
