// Color helpers for per-studio theming.
//
// withAlpha appends a 2-digit hex alpha to a `#RRGGBB` color, producing the
// `#RRGGBBAA` form that all modern browsers support. We use it to derive soft
// tints (e.g. backgrounds, hover states) from a studio's brand color without
// pulling in a color library.

export function withAlpha(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const hh = Math.round(a * 255).toString(16).padStart(2, '0');
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  return hex + hh;
}

// Relative luminance (WCAG) of a `#RRGGBB` color, used to decide whether
// white or dark text/icons read better on top of it.
export function relativeLuminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return 1;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const lin = [r!, g!, b!].map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

// The ink (foreground) color to use on top of `hex` — white on dark/
// saturated swatches, near-black on pale ones. Used by the accent-color
// picker's selected checkmark and any chip rendered directly on a swatch.
export function pickInk(hex: string): string {
  return relativeLuminance(hex) > 0.5 ? '#18181b' : '#ffffff';
}

export function brandInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return '··';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}
