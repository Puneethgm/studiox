// Public prices. Despite their names, the API's `trialAmountSgd` and a plan's `priceSgd` are MINOR units (cents) in the
// business's own currency (`PublicStudio.currency`), not Singapore dollars.

/** "SGD 25.00", "$29.00", "¥2,500": minor units shown with the currency's own number of decimals, in the visitor's locale. */
export function formatMinor(amountMinor: number, currency: string | undefined, locale?: string): string {
  const code = (currency || 'SGD').toUpperCase();
  try {
    const f = new Intl.NumberFormat(locale, { style: 'currency', currency: code });
    return f.format(amountMinor / 10 ** (f.resolvedOptions().maximumFractionDigits ?? 2));
  } catch {
    return `${code} ${(amountMinor / 100).toFixed(2)}`; // not a currency code Intl knows
  }
}
