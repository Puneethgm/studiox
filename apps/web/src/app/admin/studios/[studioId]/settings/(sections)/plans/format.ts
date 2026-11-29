/**
 * An amount stored in minor units as text with the currency code: "USD 29.00". `whole` drops ".00" from a round amount.
 * Pinned to en-US so the server and the browser print the same text.
 */
export function formatPrice(minor: number, currency: string, whole = false): string {
  const value = minor / 100;
  const digits = whole && Number.isInteger(value) ? 0 : 2;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), currencyDisplay: 'code', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    return `${currency} ${value.toFixed(digits)}`; // not an ISO code: still show what we have
  }
}

/** "Every 2 Weeks" → "Every 2 weeks". The shared cycle labels are Title Case; the app is sentence case. */
export const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
