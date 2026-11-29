// The public pages' brand-colour rules (screen 44; shared with 45-47 and the campaign previews).
import { normalizeColor, relativeLuminance } from './color';

/** The fallback brand: ink. */
export const BRAND_INK = '#030302';
const WHITE = '#ffffff';

// What a server can safely accept as a CSS colour: #rgb, #rrggbb, rgb() and hsl(). Anything else (a name, a typo,
// a value carrying CSS or url()) is rejected, so the colour can go into a style string without surprises.
const NUM = '\\d{1,3}(?:\\.\\d+)?';
const SEP = '(?:\\s*,\\s*|\\s+)';
const CSS_COLOR = new RegExp(
  `^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|rgb\\(\\s*\\d{1,3}${SEP}\\d{1,3}${SEP}\\d{1,3}\\s*\\)|hsl\\(\\s*${NUM}(?:deg)?${SEP}${NUM}%${SEP}${NUM}%\\s*\\))$`,
  'i',
);

/** The business's colour as `#rrggbb`, or ink when it is missing or not a colour we accept. */
export function brandColor(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  return CSS_COLOR.test(v) ? normalizeColor(v) : BRAND_INK;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Text colour for a surface filled with `brand`: white or ink, whichever has the higher WCAG contrast. */
export function readableOn(brand: string): string {
  const bg = relativeLuminance(brandColor(brand));
  return contrast(bg, 1) >= contrast(bg, relativeLuminance(BRAND_INK)) ? WHITE : BRAND_INK;
}
