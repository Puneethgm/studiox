// Color helpers for per-business theming.
//
// A business's brandColor can arrive as #rgb, #rrggbb, rgb() or hsl(). `parseColor` reads all four into [r, g, b];
// anything else (a name, a typo) is treated as ink, so the soft tints below never turn into the full colour.

const INK: [number, number, number] = [0x12, 0x13, 0x18];
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');

function parseColor(input: string): [number, number, number] | null {
  const s = (input ?? '').trim();
  let m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (m) return [1, 2, 3].map((i) => parseInt(m![i]! + m![i]!, 16)) as [number, number, number];
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1]!.slice(i, i + 2), 16)) as [number, number, number];
  m = s.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])].map((n) => Math.min(255, n)) as [number, number, number];
  m = s.match(/^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i);
  if (m) {
    const h = (((Number(m[1]) % 360) + 360) % 360) / 360;
    const sat = Math.min(100, Number(m[2])) / 100;
    const l = Math.min(100, Number(m[3])) / 100;
    const a = sat * Math.min(l, 1 - l);
    const f = (n: number) => { const k = (n + h * 12) % 12; return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
    return [f(0), f(8), f(4)].map(Math.round) as [number, number, number];
  }
  return null;
}

/** Any accepted colour as `#rrggbb`; ink when it can't be read. */
export function normalizeColor(color: string): string {
  return '#' + (parseColor(color) ?? INK).map(hex2).join('');
}

/** `#rrggbbaa`: the colour at the given opacity (for soft tints). Unreadable input falls back to ink. */
export function withAlpha(color: string, alpha: number): string {
  return normalizeColor(color) + hex2(Math.max(0, Math.min(1, alpha)) * 255);
}

// Relative luminance (WCAG) of a `#RRGGBB` color, used to decide whether
// white or dark text/icons read better on top of it.
export function relativeLuminance(hex: string): number {
  const rgb = parseColor(hex);
  if (!rgb) return 1;
  const [r, g, b] = rgb.map((c) => c / 255);
  const lin = [r!, g!, b!].map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

// The ink (foreground) color to use on top of `hex` — white on dark/
// saturated swatches, near-black on pale ones. Used by the accent-color
// picker's selected checkmark and any chip rendered directly on a swatch.
export function pickInk(hex: string): string {
  return relativeLuminance(hex) > 0.5 ? '#18181b' : '#ffffff';
}

export function brandInitials(name: string | null | undefined): string {
  // Skip words with no letters or digits ("&", "-") so "Bloom & Co." reads "BC", not "B&".
  const parts = (name ?? '').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (parts.length === 0) return '··';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}
