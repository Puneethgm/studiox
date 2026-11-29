import { SiteHeader } from './SiteHeader';
import { SiteFooter } from './SiteFooter';
import { siteFontClass } from './fonts';

/** Marketing chrome + readable document column for policy/legal pages. */
export function LegalShell({ title, subtitle, meta, children }: { title: string; subtitle?: string; meta?: string; children: React.ReactNode }) {
  return (
    <main className={`${siteFontClass} min-h-screen overflow-x-hidden bg-site-paper text-site-ink selection:bg-site-blush`}>
      <SiteHeader />
      <section className="px-3 pt-3 sm:px-4 sm:pt-4">
        <div className="site-grain mx-auto max-w-[1400px] rounded-[32px] bg-site-sand px-4 pb-14 pt-32 text-center sm:pb-16 sm:pt-40">
          {subtitle && <span className="text-[11.5px] font-semibold uppercase tracking-[0.09em] text-slate-500">{subtitle}</span>}
          <h1 className="mx-auto mt-4 max-w-[18ch] font-display text-[48px] leading-[0.98] tracking-[-0.025em] sm:text-[68px]">{title}</h1>
          {meta && <p className="mt-5 text-[14px] text-slate-600">{meta}</p>}
        </div>
      </section>
      <article className="site-shadow-block mx-auto mt-6 max-w-[820px] rounded-[28px] bg-white px-6 py-10 text-[15.5px] leading-[1.7] sm:mx-auto sm:px-12 sm:py-14 [&_a]:font-medium [&_a]:text-site-ink [&_a]:underline [&_a]:underline-offset-4 [&_li]:marker:text-slate-400 [&_strong]:font-semibold [&_strong]:text-site-ink">
        {children}
      </article>
      <SiteFooter />
    </main>
  );
}
