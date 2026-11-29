import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Building2, CalendarDays, Heart, Mail, MapPin, MessageCircle, Phone, Zap } from 'lucide-react';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ClosingCta } from '@/components/site/ClosingCta';
import { siteFontClass } from '@/components/site/fonts';
import { SUPPORT_EMAIL, SUPPORT_REPLY_TIME } from '@/lib/siteConfig';
import { PRODUCT } from '@/config/InfAIraSocial';

// Who runs the product (config/InfAIraSocial.ts). A company detail that isn't filled in there isn't shown.
const { company } = PRODUCT;
const PLACE = company.country ? `${company.country} ` : '';
const COMPANY_IS = `${company.name} is a ${PLACE}technology company`;

export const metadata: Metadata = {
  title: `About us — ${PRODUCT.name}`,
  description: `${COMPANY_IS} helping businesses answer every customer conversation with one inbox and AI agents.`,
  keywords: [`about ${PRODUCT.name}`, company.shortName, `${PLACE}customer messaging software`, 'AI inbox company'],
  openGraph: {
    title: `About us — ${PRODUCT.name}`,
    description: 'We help every business be the hero of its customer conversations.',
    url: `https://${PRODUCT.domain}/about`,
  },
};

const VALUES: [React.ElementType, string, string][] = [
  [MessageCircle, 'One place', 'Every channel, conversation and customer record together, instead of scattered across apps.'],
  [Zap, 'Fast answers', 'AI agents reply in seconds, day and night, and hand anything tricky to your team.'],
  [Heart, 'Human first', 'Technology that makes your people more helpful, never less personal.'],
];

const COMPANY = [
  { icon: Building2, label: 'Company', value: company.name, note: '' },
  ...(company.incorporated ? [{ icon: CalendarDays, label: 'Incorporated', ...company.incorporated }] : []),
  ...(company.address ? [{ icon: MapPin, label: 'Address', value: company.address.line, note: company.address.line2 }] : []),
];

const CONTACT = [
  ...(company.phone ? [{ icon: Phone, label: 'Phone', value: company.phone.shown, note: 'Call or WhatsApp us', href: `tel:${company.phone.dial}` }] : []),
  { icon: Mail, label: 'Email', value: SUPPORT_EMAIL, note: `We reply ${SUPPORT_REPLY_TIME}`, href: `mailto:${SUPPORT_EMAIL}` },
  ...(company.address ? [{ icon: MapPin, label: 'Visit', value: company.address.short, note: company.address.hours, href: company.address.map }] : []),
];

function Row({ icon: Icon, label, value, note }: { icon: React.ElementType; label: string; value: string; note: string }) {
  return (
    <>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--bg-page)]"><Icon className="h-4.5 w-4.5" strokeWidth={1.8} /></span>
      <div className="min-w-0">
        <div className="text-[12px] leading-[16px] text-[var(--text-secondary)]">{label}</div>
        <div className="break-words text-[14.5px] font-semibold leading-5 tracking-[-0.01em]">{value}</div>
        {note && <div className="mt-0.5 text-[12.5px] leading-[16px] text-[var(--text-secondary)]">{note}</div>}
      </div>
    </>
  );
}

const ROW = 'flex items-start gap-3';

export default function AboutPage() {
  return (
    <main className={`${siteFontClass} min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]`}>
      <SiteHeader />

      <section className="px-4 pt-28 sm:px-8 sm:pt-36">
        <div className="mx-auto max-w-[1180px] text-center">
          <span className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">About us</span>
          <h1 className="mt-3 font-display text-[40px] leading-[1.05] tracking-[-0.03em] sm:text-[64px]">
            Helping every business be the <em className="italic">hero</em>
          </h1>
          <p className="mx-auto mt-4 max-w-[58ch] text-[16px] text-[var(--text-secondary)] sm:text-[18px]">
            {`${COMPANY_IS}. We build ${PRODUCT.name} so that any business, from a single shop to a brand with many locations, can answer every customer quickly, warmly and on whichever channel they use.`}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <Link href="/pricing" className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--text-primary)] px-6 text-[14.5px] font-medium text-white">
              Get started <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/#product" className="inline-flex h-11 items-center rounded-full border border-[var(--border-default)] bg-[var(--bg-card)] px-6 text-[14.5px] font-medium">
              See the platform
            </Link>
          </div>
        </div>
      </section>

      {/* What we believe — same compact grid-of-rows pattern as the homepage's capability strip */}
      <section className="mx-auto mt-24 max-w-[1180px] px-4 sm:px-8">
        <div className="text-center">
          <span className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">What we believe</span>
        </div>
        <div className="mt-10 grid grid-cols-1 gap-px overflow-hidden rounded-[20px] border border-[var(--border-default)] bg-[var(--border-default)] sm:grid-cols-3">
          {VALUES.map(([Icon, title, text]) => (
            <div key={title} className="flex gap-3 bg-[var(--bg-card)] p-5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--bg-page)]"><Icon className="h-4.5 w-4.5" strokeWidth={1.8} /></span>
              <div><div className="text-[14.5px] font-medium">{title}</div><p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{text}</p></div>
            </div>
          ))}
        </div>
      </section>

      {/* Company + contact — one flat hairline sheet, two columns */}
      <section className="mx-auto mt-24 max-w-[1180px] px-4 sm:px-8">
        <div className="overflow-hidden rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
          <div className="grid sm:grid-cols-2 sm:divide-x sm:divide-[var(--border-default)]">
            <div className="p-6 sm:p-8">
              <span className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Company details</span>
              <ul className="mt-5 flex flex-col gap-5">{COMPANY.map((c) => <li key={c.label} className={ROW}><Row {...c} /></li>)}</ul>
            </div>
            <div className="border-t border-[var(--border-default)] p-6 sm:border-t-0 sm:p-8">
              <span className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Get in touch</span>
              <ul className="mt-5 flex flex-col gap-5">
                {CONTACT.map(({ href, ...c }) => (
                  <li key={c.label}>
                    <a href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`${ROW} hover:[&_.font-semibold]:underline`}><Row {...c} /></a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <ClosingCta
        title={<>Ready to answer every customer, <em className="italic">instantly</em>?</>}
        text={`See how ${PRODUCT.name} can work for your business.`}
        primary={{ href: '/pricing', label: 'Get started' }}
        secondary={{ href: '/#live', label: 'See it in action' }}
      />

      <SiteFooter />
    </main>
  );
}
