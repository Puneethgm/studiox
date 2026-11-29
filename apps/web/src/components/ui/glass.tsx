import type { CSSProperties } from 'react';

// Glass pills (same recipe as ConfirmDialog): inset top highlight, soft layered shadow, hairline ring,
// backdrop blur and a 1px hover lift. Use `glassWhite` for secondary actions; the main action is solid (`glassTint`).
export const GLASS =
  'relative overflow-hidden rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,.45),0_12px_12px_2px_rgba(0,0,0,.08),0_2px_4px_-1px_rgba(0,0,0,.06)] ring-1 backdrop-blur-md transition-[transform,box-shadow,background-color] duration-300 hover:-translate-y-px hover:shadow-[inset_0_1px_0_rgba(255,255,255,.5),0_20px_25px_4px_rgba(0,0,0,.1),0_10px_10px_-5px_rgba(0,0,0,.04)] active:translate-y-0 active:scale-[.97] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none';

/** White glass: the website's glass CTA (`.site-glass-btn`), like the Filters pill on the sky. */
export const glassWhite = `${GLASS} site-glass-btn bg-white/40 text-site-ink2 ring-site-ink/10 focus-visible:ring-site-ink/35 dark:bg-white/5 dark:text-zinc-100 dark:ring-white/10`;

/** Primary action: a solid pill in ink (default) or a business's brand colour, like the platform's black Button.
 *  Deliberately not glass: tinted glass read as muddy, so only white secondary actions use the glass recipe. */
export const glassTintClass =
  'relative inline-flex rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.06),0_1px_1px_rgba(0,0,0,0.04)] transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/25 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50';
export function glassTint(hex = '#121318', text = '#ffffff'): CSSProperties {
  return { background: hex, color: text };
}
