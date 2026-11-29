// Ad tracking on the public pages, per business: the thank-you page (46) and the trial / plan payment page (47) both load it
// through loadTagManager. Hard-coded until the backend has a per-business setting (BACKEND-NEEDS.md, "Public campaign pages").

const PUBLIC_TRACKING: Record<string, { gtmId: string }> = {
  // This business's own request: its container must never load on anyone else's pages.
  'fs8-tanjong-pagar': { gtmId: 'GTM-MFMVVD3D' },
};

export const trackingFor = (studioSlug: string): { gtmId: string } | undefined =>
  Object.hasOwn(PUBLIC_TRACKING, studioSlug) ? PUBLIC_TRACKING[studioSlug] : undefined;

/**
 * Starts a Google Tag Manager container, once per page load. It does what Google's snippet does, without an inline script.
 *
 * The CSP nonce is read from the page itself, not passed down from the server: after an in-app navigation the browser still
 * enforces the policy of the first page it loaded, and the nonce the server made for the new route doesn't match it.
 */
export function loadTagManager(gtmId: string): void {
  const src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
  if (document.querySelector(`script[src="${src}"]`)) return;
  const w = window as Window & { dataLayer?: unknown[] };
  (w.dataLayer ??= []).push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  // Tag Manager copies this nonce onto the tags it adds. Browsers expose it as a property, not as a readable attribute.
  const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
  if (nonce) script.setAttribute('nonce', nonce);
  document.head.appendChild(script);
}
