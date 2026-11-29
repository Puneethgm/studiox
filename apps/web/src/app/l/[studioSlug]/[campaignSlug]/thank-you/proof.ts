// Did this visitor really just send the form? Screen 44 stores the time of a successful send under sentKey(); this page reads it.
// Pure, so proof.check.ts can run it.

/** How long after sending the thank-you page can still be shown. */
export const PROOF_FOR_MS = 30 * 60_000;

/**
 * Which send has already been reported to ad tracking. Its own key: screen 44 reads the sent time as a number for its resend
 * guard, so that value is left exactly as it wrote it.
 */
export const countedKey = (studioSlug: string, campaignSlug: string) => `counted_${studioSlug}_${campaignSlug}`;

/** `show`: a send in the last 30 minutes. `count`: tracking hasn't counted that send yet. */
export function readProof(sent: string | null, counted: string | null, now: number): { show: boolean; count: boolean } {
  const at = Number(sent);
  // A minute of leeway, in case the device's clock was set back after sending.
  const show = !!sent && Number.isFinite(at) && at > 0 && at <= now + 60_000 && now - at <= PROOF_FOR_MS;
  return { show, count: show && counted !== sent };
}
