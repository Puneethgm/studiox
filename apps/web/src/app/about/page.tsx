import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Building2, CalendarDays, Check, Heart, Mail, MapPin, MessageCircle, Phone, Star, Zap } from 'lucide-react';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ClosingCta } from '@/components/site/ClosingCta';
import { ChannelIcon } from '@/components/site/ChannelIcon';
import { Reveal } from '@/components/site/Reveal';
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

const STATS: [string, string][] = [
  ['7', 'channels in one inbox'],
  ['<30s', 'to a first reply'],
  ['24/7', 'always on'],
  ['1–100', 'studios, one login'],
];

const PROMISES = [
  'Your data stays yours, kept separate from every other studio.',
  'Your team can take over any conversation, at any time.',
  'Cancel any time. No lock-in.',
  'Go live the same day you upload your FAQs.',
];

function Eyebrow({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <span className={`text-[12px] font-semibold uppercase tracking-[0.12em] text-site-accent ${className}`}>{children}</span>;
}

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
const CARD = 'rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)]';

function BeliefCard({ n, icon: Icon, title, text, children }: { n: string; icon: React.ElementType; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className={`${CARD} flex flex-col p-7`}>
      <div className="flex items-start justify-between">
        <span className="grid h-[52px] w-[52px] place-items-center rounded-2xl bg-site-accent/10 text-site-accent"><Icon className="h-[26px] w-[26px]" strokeWidth={1.8} /></span>
        <span className="font-display text-[56px] leading-[.9] text-[#e5e0d8]" aria-hidden="true">{n}</span>
      </div>
      <h3 className="mt-6 text-[24px] font-medium">{title}</h3>
      <p className="mt-2 flex-1 text-[15px] leading-[1.55] text-[var(--text-secondary)]">{text}</p>
      <div className="mt-6 flex min-h-[48px] items-center">{children}</div>
    </div>
  );
}

export default function AboutPage() {
  return (
    <main className={`${siteFontClass} min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]`}>
      <Reveal />
      <SiteHeader />

      {/* Hero with a collage */}
      <section className="px-4 pt-28 sm:px-8 sm:pt-36">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-12">
          <div data-reveal className="min-w-0 flex-[1_1_440px]">
            <Eyebrow>About us</Eyebrow>
            <h1 className="mt-4 font-display text-[44px] leading-[1.02] tracking-[-0.03em] sm:text-[64px] lg:text-[76px]">
              Helping every studio be the <em className="italic text-site-accent">hero</em>
            </h1>
            <p className="mt-5 max-w-[34em] text-[18px] leading-[1.55] text-[var(--text-secondary)] sm:text-[20px]">
              {`${COMPANY_IS}. We build ${PRODUCT.name} so that any business, from a single studio to a brand with many locations, can answer every customer quickly, warmly and on whichever channel they use.`}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/pricing" className="inline-flex h-12 items-center gap-2 rounded-full bg-site-ink px-7 text-[15px] font-medium text-white transition-all hover:-translate-y-0.5 hover:bg-site-accent">
                Get started <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/#features" className="inline-flex h-12 items-center rounded-full border border-site-ink px-7 text-[15px] font-medium transition-colors hover:bg-white">
                See the platform
              </Link>
            </div>
          </div>

          <div data-reveal className="relative mx-auto h-[520px] max-w-[520px] flex-[1_1_400px]" aria-label="Illustration: a studio chat and a reward message">
            <div className="absolute left-1/2 top-1/2 h-[440px] w-[440px] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-site-accent/10" />
            <div className="absolute left-[4%] top-[12%] w-[300px] max-w-[78%] -rotate-[4deg] rounded-3xl border border-[var(--border-default)] bg-white p-[18px] shadow-[0_20px_50px_rgba(18,19,24,.12)]">
              <div className="mb-2.5 text-[12px] font-semibold text-[var(--text-secondary)]">Iron &amp; Flow Studio</div>
              <div className="max-w-[88%] rounded-2xl rounded-bl-[4px] bg-[#f3f0ea] px-3 py-2.5 text-[14px] leading-[1.4]">Is there a spot in tonight’s class?</div>
              <div className="ml-auto mt-2 max-w-[88%] rounded-2xl rounded-br-[4px] bg-site-accent/10 px-3 py-2.5 text-[14px] leading-[1.4]">
                <div className="mb-0.5 text-[10.5px] font-semibold text-site-accent">AI assistant</div>Yes! I saved you a place at 7pm.
              </div>
            </div>
            <div className="absolute bottom-[10%] right-0 w-[250px] max-w-[70%] rotate-[5deg] rounded-3xl bg-site-ink p-[18px] text-white shadow-[0_20px_50px_rgba(18,19,24,.2)]">
              <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-site-accent-lt">Birthday reward</div>
              <div className="mt-2 text-[15px] leading-[1.45]">Happy birthday, Jess! A free class is on us this week.</div>
            </div>
            <div className="absolute bottom-[6%] left-0 grid h-[84px] w-[84px] -rotate-[10deg] place-items-center rounded-full bg-site-accent text-white shadow-[0_12px_30px_rgba(18,19,24,.18)]">
              <Star className="h-10 w-10 fill-white" strokeWidth={1.5} />
            </div>
            <div className="absolute right-[2%] top-[6%] rounded-full border border-[var(--border-default)] bg-white px-3.5 py-2 text-[13px] font-medium shadow-[0_8px_24px_rgba(18,19,24,.08)]">Made in Singapore</div>
          </div>
        </div>
      </section>

      {/* Mission */}
      <section className="mt-16 bg-site-accent py-16 text-white sm:mt-24 sm:py-24">
        <div data-reveal className="mx-auto max-w-[980px] px-4 text-center sm:px-8">
          <div className="text-[12px] font-semibold uppercase tracking-[0.12em]">Our mission</div>
          <p className="mt-5 font-display text-[34px] leading-[1.1] tracking-[-0.025em] sm:text-[48px] lg:text-[60px]">
            Studio owners should spend their day with <em className="italic">members,</em> not inside inboxes.
          </p>
        </div>
      </section>

      {/* Numbers */}
      <section className="border-b border-[var(--border-default)] bg-white py-12 sm:py-20">
        <div data-stagger className="mx-auto flex max-w-[1200px] flex-wrap items-start gap-8 px-4 sm:px-8">
          {STATS.map(([v, l]) => (
            <div key={l} className="min-w-[180px] flex-1 text-center">
              <div className="whitespace-nowrap font-display text-[36px] leading-[1.1] tracking-[-0.02em] sm:text-[44px] lg:text-[52px]">{v}</div>
              <div className="mt-2 text-[15px] text-[var(--text-secondary)]">{l}</div>
            </div>
          ))}
        </div>
      </section>

      {/* What we believe */}
      <section className="mx-auto max-w-[1200px] px-4 py-16 sm:px-8 sm:py-24 lg:py-28">
        <div data-reveal className="max-w-[720px]">
          <Eyebrow>What we believe</Eyebrow>
          <h2 className="mt-3 font-display text-[32px] leading-[1.08] tracking-[-0.025em] sm:text-[44px] lg:text-[52px]">
            Three ideas behind <em className="italic text-site-accent">everything we build.</em>
          </h2>
        </div>
        <div data-stagger className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-3">
          <BeliefCard n="01" icon={MessageCircle} title="One place" text="Every channel, conversation and customer record together, instead of scattered across apps.">
            <span className="flex">
              <ChannelIcon channel="WhatsApp" size={44} className="rounded-full border-[3px] border-white bg-white shadow-sm" />
              <ChannelIcon channel="Instagram" size={44} className="-ml-3 rounded-full border-[3px] border-white bg-white shadow-sm" />
              <ChannelIcon channel="Facebook" size={44} className="-ml-3 rounded-full border-[3px] border-white bg-white shadow-sm" />
            </span>
            <span className="ml-3 text-[13px] text-[var(--text-secondary)]">+ 4 more channels</span>
          </BeliefCard>
          <BeliefCard n="02" icon={Zap} title="Fast answers" text="AI agents reply in seconds, day and night, and hand anything tricky to your team.">
            <span className="rounded-full bg-site-accent/10 px-3.5 py-2 text-[13px] font-semibold text-site-accent-dk">Replied in 6 seconds</span>
          </BeliefCard>
          <BeliefCard n="03" icon={Heart} title="Human first" text="Technology that makes your people more helpful, never less personal.">
            <span className="rounded-full bg-site-accent/10 px-3.5 py-2 text-[13px] font-semibold text-site-accent-dk">AI</span>
            <ArrowRight className="mx-2.5 h-6 w-6 text-[var(--text-secondary)]" strokeWidth={1.8} />
            <span className="rounded-full bg-site-ink px-3.5 py-2 text-[13px] font-semibold text-white">Your team</span>
          </BeliefCard>
        </div>
      </section>

      {/* Story */}
      <section className="mx-auto max-w-[1200px] px-4 pb-16 sm:px-8 sm:pb-24 lg:pb-28">
        <div data-reveal className="flex flex-wrap overflow-hidden rounded-[28px] bg-site-ink text-white">
          <div className="min-w-[280px] flex-[1_1_420px] p-8 sm:p-12 lg:p-16">
            <Eyebrow className="!text-site-accent-lt">Our story</Eyebrow>
            <h2 className="mt-3 font-display text-[32px] leading-[1.08] tracking-[-0.025em] text-white sm:text-[44px]">Born inside a fitness brand.</h2>
            <p className="mt-5 text-[17px] leading-[1.6] text-white/75">
              {PRODUCT.name} is an initiative of 1Hero, a Singapore-based fitness brand. Studio life is full of 6am classes, trial sign-ups and messages that arrive at midnight. We built the assistant we wished every studio had: one that answers fast, remembers everything, and lets people stay people.
            </p>
          </div>
          <div
            className="relative min-h-[340px] min-w-[280px] flex-[1_1_360px] bg-[#17181d]"
            style={{ backgroundImage: 'radial-gradient(circle, rgba(255,255,255,.22) 1.5px, transparent 1.7px)', backgroundSize: '20px 20px' }}
            aria-label="Illustration: a pin on Singapore"
          >
            <div className="absolute left-1/2 top-1/2 h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-site-accent-lt opacity-35" />
            <div className="absolute left-1/2 top-1/2 h-[92px] w-[92px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-site-accent-lt opacity-60" />
            <div className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-site-accent-lt" />
            <div className="absolute left-1/2 top-[calc(50%+100px)] -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-4 py-2 text-[14px] font-medium text-site-ink">Singapore</div>
          </div>
        </div>
      </section>

      {/* Promise */}
      <section className="border-y border-[var(--border-default)] bg-white py-14 sm:py-20">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-start gap-12 px-4 sm:px-8">
          <div data-reveal className="min-w-[260px] flex-[1_1_320px]">
            <Eyebrow>Our promise</Eyebrow>
            <h2 className="mt-3 font-display text-[30px] leading-[1.1] tracking-[-0.025em] sm:text-[44px]">What every studio can count on</h2>
          </div>
          <ul data-stagger className="flex min-w-[280px] flex-[1_1_420px] flex-col gap-4">
            {PROMISES.map((t) => (
              <li key={t} className="flex items-start gap-3 text-[16px] leading-[1.5]"><Check className="mt-0.5 h-[18px] w-[18px] shrink-0 text-site-accent" strokeWidth={2} />{t}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Company + contact: one flat hairline sheet, two columns */}
      <section className="mx-auto max-w-[1200px] px-4 py-16 sm:px-8 sm:py-24 lg:py-28">
        <div data-reveal className="max-w-[720px]">
          <Eyebrow>Find us</Eyebrow>
          <h2 className="mt-3 font-display text-[32px] leading-[1.08] tracking-[-0.025em] sm:text-[44px] lg:text-[52px]">Say hello. <em className="italic text-site-accent">We reply fast.</em></h2>
        </div>
        <div data-reveal className="mt-10 overflow-hidden rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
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
        text={`See how ${PRODUCT.name} can work for your studio.`}
        primary={{ href: '/pricing', label: 'Get started' }}
        secondary={{ href: '/#how', label: 'See it in action' }}
      />

      <SiteFooter />
    </main>
  );
}
