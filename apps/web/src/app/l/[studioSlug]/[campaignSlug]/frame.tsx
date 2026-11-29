import type { ReactNode } from 'react';
import { SiteLogo } from '@/components/site/Logo';
import { cn } from '@/lib/cn';
import { brandInitials } from '@/lib/color';
import { brandColor, readableOn } from '@/lib/brand';
import { PRODUCT } from '@/config/InfAIraSocial';

/** "Powered by 1herosocial", linking to the site home in a new tab. */
export function PoweredBy() {
  return (
    <footer className="flex justify-center px-4 pt-8">
      <a href="/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-md px-1 py-1 text-[12px] leading-4 text-[#6B6862] hover:text-site-ink2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2">
        <span aria-hidden="true" className="flex text-site-ink2"><SiteLogo className="h-3.5 w-auto" /></span>
        Powered by {PRODUCT.name}
      </a>
    </footer>
  );
}

/**
 * The public pages' paper: #FCF9F7, a 320px wash of the business's colour at the top, and the footer.
 * `center` centres the content on every screen; otherwise it is centred from 1024px, when the window is tall enough.
 * `preview` (admin previews) drops the full-window height.
 */
export function PublicFrame({ brand, center = false, footer = true, preview = false, children }: { brand?: string; center?: boolean; footer?: boolean; preview?: boolean; children: ReactNode }) {
  return (
    <main className={cn('relative isolate flex flex-col overflow-x-clip bg-site-paper font-site text-site-ink2', preview ? 'pb-6' : 'min-h-screen pb-6')}>
      {brand && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[320px]"
          style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${brandColor(brand)} 10%, transparent), transparent)` }} />
      )}
      <div className={cn('flex flex-1 flex-col', center ? 'justify-center' : !preview && 'lg:justify-center')}>{children}</div>
      {footer && <PoweredBy />}
    </main>
  );
}

/** The business's 40px tile: its logo, or its initials in a readable colour on the brand. */
export function LogoTile({ brand, name, logoUrl }: { brand: string; name: string; logoUrl?: string | null }) {
  const color = brandColor(brand);
  return (
    <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[10px] text-[15px] font-medium leading-none" style={{ background: color, color: readableOn(color) }}>
      {logoUrl
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logoUrl} alt="" className="h-full w-full object-cover" />
        : brandInitials(name)}
    </span>
  );
}
