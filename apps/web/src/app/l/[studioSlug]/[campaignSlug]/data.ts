// The public page's two reads, de-duplicated per request: generateMetadata, the page and not-found all ask.
import { cache } from 'react';
import { fetchPublicCampaign, fetchPublicStudio, type PublicCampaign } from '@/lib/public';

export const getStudio = cache(fetchPublicStudio);
export const getCampaign = cache(fetchPublicCampaign);

/**
 * Whether there is an offer to show. The API is expected to 404 an inactive campaign (BACKEND-NEEDS.md C7);
 * `active: false` is treated the same, in case it sends the campaign instead.
 */
export const isLive = (c: PublicCampaign | null): c is PublicCampaign =>
  !!c && (c as PublicCampaign & { active?: boolean }).active !== false;
