import Link from 'next/link';
import { ArrowRight, Mail, MapPin, Phone } from 'lucide-react';
import { SUPPORT_EMAIL } from '@/lib/siteConfig';
import { PRODUCT, type Product } from '@/config/InfAIraSocial';

// The icons; the addresses come from config/InfAIraSocial.ts.
const SOCIALS = [
  { label: 'Instagram' as const, d: 'M12 2.16c3.2 0 3.58.01 4.85.07 3.25.15 4.77 1.69 4.92 4.92.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.15 3.22-1.66 4.77-4.92 4.92-1.27.06-1.64.07-4.85.07s-3.58-.01-4.85-.07c-3.26-.15-4.77-1.7-4.92-4.92C2.17 15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85C2.38 3.92 3.9 2.38 7.15 2.23 8.42 2.17 8.8 2.16 12 2.16zM12 0C8.74 0 8.33.01 7.05.07 2.7.27.27 2.69.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.2 4.36 2.62 6.78 6.98 6.98C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c4.35-.2 6.78-2.62 6.98-6.98.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95C23.73 2.7 21.31.27 16.95.07 15.67.01 15.26 0 12 0zm0 5.84a6.16 6.16 0 1 0 0 12.32 6.16 6.16 0 0 0 0-12.32zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.41-11.85a1.44 1.44 0 1 0 0 2.88 1.44 1.44 0 0 0 0-2.88z' },
  { label: 'Facebook' as const, d: 'M24 12.07C24 5.44 18.63.07 12 .07S0 5.44 0 12.07c0 5.99 4.39 10.95 10.13 11.85v-8.38H7.08v-3.47h3.05V9.43c0-3.01 1.79-4.67 4.53-4.67 1.31 0 2.69.24 2.69.24v2.95h-1.52c-1.49 0-1.95.93-1.95 1.87v2.25h3.33l-.53 3.47h-2.8v8.38C19.61 23.03 24 18.06 24 12.07z' },
  { label: 'TikTok' as const, d: 'M12.53.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.02 1.59 4.18.96 1.15 2.27 1.95 3.73 2.28v4.25a8.5 8.5 0 0 1-4.42-1.46 7 7 0 0 1-2.06-2.39v7.94a8.3 8.3 0 0 1-.79 3.59 7.4 7.4 0 0 1-5.6 4.32 8 8 0 0 1-3.68-.04A7.4 7.4 0 0 1 .1 13.98a7.5 7.5 0 0 1 7.88-6.13l.02 4.45a3.6 3.6 0 0 0-3.32 1.07 3.4 3.4 0 0 0-.68 3.4 3.4 3.4 0 0 0 2.77 2.07 3.4 3.4 0 0 0 3.13-1.66c.32-.55.48-1.18.47-1.82V.02z' },
  // X mark supplied by the user (public/assets/logos/x.svg); 16-unit path, so it carries its own viewBox.
  { label: 'X' as const, vb: '-2.67 -2.67 21.33 21.33', d: 'M12.6 0.75h2.454l-5.36 6.142L16 15.25h-4.937l-3.867 -5.07 -4.425 5.07H0.316l5.733 -6.57L0 0.75h5.063l3.495 4.633L12.601 0.75Zm-0.86 13.028h1.36L4.323 2.145H2.865z' },
];

type Item = readonly [href: string, label: string];

const GROUPS: { title: string; links: readonly Item[] }[] = [
  { title: 'Product', links: [['/#product', 'Features'], ['/#live', 'See it live'], ['/#industries', 'Who it’s for'], ['/pricing', 'Pricing']] },
  { title: 'Company', links: [['/about', 'About us'], ['https://infaira.ai/', 'InfAIra']] },
  { title: 'Legal', links: [['/privacy', 'Privacy policy'], ['/terms', 'Terms of service'], ['/delete-account', 'Delete account']] },
];

const ext = (href: string) => (/^https?:/.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {});

/** Link with the footer's grow-from-left underline (300ms). */
function FooterLink({ href, children, className = '' }: { href: string; children: React.ReactNode; className?: string }) {
  const inner = <>{children}<span className="absolute -bottom-px left-0 h-px w-0 bg-current opacity-30 transition-all duration-300 ease-in-out group-hover:w-full" /></>;
  const cls = `group relative inline-flex items-center gap-3 ${className}`;
  return href.startsWith('/') ? <Link href={href} className={cls}>{inner}</Link> : <a href={href} className={cls} {...ext(href)}>{inner}</a>;
}

const Label = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] leading-[20px] text-white/55">{children}</p>;

/**
 * Dark rounded footer panel (24px radius, #030302, paper grain). Structure: a two-tone
 * display sign-off, three action columns (talk / start / follow), a 0.5px rule, link groups, bottom bar.
 */
export function SiteFooter({ product = PRODUCT }: { product?: Product } = {}) {
  return (
    <footer className="relative mx-3 mb-3 mt-12 overflow-hidden rounded-3xl bg-site-ink2 px-6 text-white md:mx-4 md:mb-4 md:mt-24 md:px-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 select-none opacity-15 mix-blend-screen" style={{ backgroundImage: 'url(/assets/paper-texture.webp)', backgroundSize: '298px 211px', filter: 'contrast(8) brightness(.4)' }} />
      <div className="relative z-[1] mx-auto flex w-full max-w-[1160px] flex-col py-10 md:py-12 2xl:py-16">
        {/* styles on spans: the marketing heading reset (.font-site h* → inherit) would override classes on the h2 */}
        <h2 className="font-display text-[clamp(34px,5vw,72px)] leading-[1]">
          <span className="block tracking-[-0.03em] text-white">Every customer heard.</span>
          <span className="block tracking-[-0.03em] text-white/45">Every message <em className="italic">answered.</em></span>
        </h2>

        <div className="mt-8 grid gap-7 md:mt-10 md:grid-cols-3 md:gap-8">
          <div>
            <Label>Talk to us</Label>
            <div className="mt-2 flex flex-col gap-1.5 text-[16px] font-medium tracking-[-0.02em]">
              <FooterLink href={`mailto:${SUPPORT_EMAIL}`} className="w-fit"><Mail className="h-4 w-4 shrink-0" strokeWidth={1.5} /><span className="break-all">{SUPPORT_EMAIL}</span></FooterLink>
              {product.company.phone && (
                <FooterLink href={`tel:${product.company.phone.dial}`} className="w-fit"><Phone className="h-4 w-4 shrink-0" strokeWidth={1.5} />{product.company.phone.shown}</FooterLink>
              )}
            </div>
          </div>

          <div>
            <Label>Account</Label>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <Link href="/pricing" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-[14px] font-medium text-site-ink2 transition-transform duration-300 hover:-translate-y-0.5">
                Get started <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/login" className="inline-flex h-10 items-center rounded-full border-[0.5px] border-white/30 px-5 text-[14px] font-medium text-white transition-colors duration-300 hover:bg-white/10">Log in</Link>
            </div>
          </div>

          {product.socials && (
            <div>
              <Label>Follow along</Label>
              <div className="mt-2 flex flex-wrap gap-3">
                {SOCIALS.map((s) => {
                  const href = product.socials![s.label];
                  return (
                    <a key={s.label} href={href} aria-label={s.label} {...ext(href)}
                      className="grid h-10 w-10 place-items-center rounded-full border-[0.5px] border-white/30 text-white transition-colors duration-300 hover:bg-white hover:text-site-ink2">
                      <svg viewBox={'vb' in s ? s.vb : '0 0 24 24'} fill="currentColor" className="h-[18px] w-[18px]" aria-hidden="true"><path d={s.d} /></svg>
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="mt-8 h-[0.5px] w-full bg-white/20 md:mt-10" />

        <div className="mt-6 grid grid-cols-2 gap-6 md:grid-cols-4">
          {GROUPS.map((g) => (
            <nav key={g.title} aria-label={g.title}>
              <Label>{g.title}</Label>
              <ul className="mt-2 flex flex-col gap-1.5 text-[14px] font-medium tracking-[-0.01em] text-white/90">
                {g.links.map(([href, label]) => <li key={href}><FooterLink href={href}>{label}</FooterLink></li>)}
              </ul>
            </nav>
          ))}
          {product.company.address && (
            <div>
              <Label>Visit</Label>
              <FooterLink href={product.company.address.map} className="mt-2 items-start text-[14px] font-medium leading-[1.4] tracking-[-0.01em] text-white/90">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />{product.company.address.footer[0]}<br className="hidden md:block" /> {product.company.address.footer[1]}
              </FooterLink>
            </div>
          )}
        </div>

        <div className="mt-8 flex flex-col-reverse gap-3 border-t-[0.5px] border-white/20 pt-5 text-[13px] leading-[1.4] tracking-[-0.02em] text-white/70 md:flex-row md:items-center md:justify-between">
          <p>© {new Date().getFullYear()} {product.name}. All rights reserved.</p>
          <a href="https://infaira.ai/" target="_blank" rel="noopener noreferrer" className="flex w-fit items-center gap-2 text-white/80 hover:text-white">
            <img src="/web-app-manifest-192x192.png" alt="" className="h-4 w-4 rounded-sm" /> Powered by InfAIra
          </a>
        </div>
      </div>
    </footer>
  );
}
