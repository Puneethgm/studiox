'use client';

import { useState } from 'react';
import { Check, ChevronDown, CreditCard, RefreshCw, Sparkles } from 'lucide-react';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ClosingCta } from '@/components/site/ClosingCta';
import { siteFontClass } from '@/components/site/fonts';
import { SUPPORT_EMAIL } from '@/lib/siteConfig';
import { PRODUCT } from '@/config/InfAIraSocial';

type Tier = {
  name: string;
  /** Monthly price in SGD; null = custom pricing (shown as "Custom"). */
  price: number | null;
  description: string;
  /** Extra line under the price, e.g. how custom pricing is worked out. */
  note?: string;
  /** What the plan's button says. */
  cta: string;
  features: string[];
  highlight?: boolean;
};

// The plans shown on this page. They are written here, not read from the live "platform_plans" setting: that setting
// also drives the Stripe upgrade checkout (which looks plans up by exact name), so changing it is a billing change.
// Each plan lists only what it adds; the card adds "Everything in <previous plan>, plus:" itself.
const TIERS: Tier[] = [
  {
    name: 'Starter',
    price: 249,
    description: 'For a single studio getting started with an AI-powered inbox.',
    cta: 'Get started',
    features: [
      '1 studio',
      'Unified customer inbox',
      'AI-powered reply assistant',
      'Studio-specific FAQ knowledge base',
      'WhatsApp and Instagram conversations',
      'Basic lead management',
      'Human handover',
      'Email support',
    ],
  },
  {
    name: 'Grow',
    price: 299,
    description: 'Everything you need to manage and grow your studio.',
    cta: 'Get started',
    highlight: true,
    features: [
      'Advanced AI conversations',
      'Complete lead pipeline and follow-ups',
      'AI-powered campaigns and content planning',
      'Campaign scheduling and management',
      'Member engagement and retention campaigns',
      'Birthday rewards and win-back communication',
      'Analytics and performance dashboards',
      'Stripe payments and recurring memberships',
      'Advanced automation and workflows',
    ],
  },
  {
    name: 'Scale',
    price: null,
    description: 'One connected platform across all your studios.',
    note: 'Pricing based on the number of studios, requirements and implementation scope.',
    cta: 'Talk to us',
    features: [
      'Multiple studio management',
      'Centralised owner dashboard',
      'Individual studio-level data and access',
      'Consolidated performance visibility',
      'Custom AI configuration',
      'Multi-location campaign management',
      'Integration support',
      'Dedicated onboarding and support',
    ],
  },
];

const PROMISES: [React.ElementType, string, string][] = [
  [RefreshCw, 'Flexible', 'Upgrade, downgrade or cancel any time. No lock-in.'],
  [CreditCard, 'Secure payments', 'Checkout and billing are handled securely by Stripe.'],
  [Sparkles, 'Fast set-up', 'Upload your FAQs and your AI agents can use them straight away.'],
];

/** A plan button is an email to support with the plan in the subject, until plan checkout is set up for these plans. */
const planHref = (name: string) => `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${PRODUCT.name} plan: ${name}`)}`;

const FAQS = [
  { q: 'Can I change or cancel my plan later?', a: 'Yes. Upgrade, downgrade or cancel any time. Your conversations and contacts stay with you when you switch.' },
  { q: 'Which channels can I connect?', a: 'WhatsApp, Instagram and Facebook Messenger, depending on your plan. Each plan above lists the channels it includes.' },
  { q: 'How quickly can my AI agent start replying?', a: 'As soon as you upload your FAQs. They’re ready for your agents instantly, so you can go live the same day.' },
  { q: 'How are payments handled?', a: 'Checkout and billing are processed securely by Stripe. We never see or store your card details.' },
  { q: 'Not sure which plan fits?', a: `Tell us how many locations and channels you run and we’ll recommend the right setup. Email ${SUPPORT_EMAIL}.` },
];

// Bold the value that makes a line an upgrade ("Up to 3", "Unlimited", "24/7", "Advanced"…).
const KEY = /^(Up to \d[\d,]*|Unlimited|24\/7|\d[\d,]*|Advanced|Custom|Dedicated|Multi-agent|White-label)\b/;

function Feature({ text, dark }: { text: string; dark?: boolean }) {
  const m = text.match(KEY);
  return (
    <li className={`flex items-start gap-2 text-[13.5px] leading-[1.4] ${dark ? 'text-white/75' : 'text-[var(--text-secondary)]'}`}>
      <Check className={`mt-[3px] h-[14px] w-[14px] shrink-0 ${dark ? 'text-white/60' : 'text-[var(--text-secondary)]'}`} strokeWidth={2} />
      <span>{m ? <><b className={`font-semibold ${dark ? 'text-white' : 'text-[var(--text-primary)]'}`}>{m[0]}</b>{text.slice(m[0].length)}</> : text}</span>
    </li>
  );
}

export default function PricingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const prevOf = (t: Tier) => TIERS[TIERS.indexOf(t) - 1];

  const choose = (t: Tier, dark?: boolean) => (
    <a
      href={planHref(t.name)}
      className={`inline-flex h-10 w-full items-center justify-center rounded-full px-6 text-[14px] font-medium ${
        dark ? 'bg-white text-[var(--text-primary)]' : 'bg-[var(--text-primary)] text-white'
      }`}
    >
      {t.cta}
    </a>
  );

  const Plan = ({ t, dark }: { t: Tier; dark?: boolean }) => (
    <div className="flex h-full flex-col">
      <span className="text-[13px] font-medium uppercase tracking-[0.04em] text-[var(--text-secondary)]">{t.name}</span>
      <div className="mt-2 flex items-baseline gap-1.5">
        {t.price === null ? (
          <span className="font-display text-[40px] leading-[1.1] tracking-[-0.03em]">Custom</span>
        ) : (
          <>
            <span className={`text-[15px] ${dark ? 'text-white/50' : 'text-[var(--text-secondary)]'}`}>SGD</span>
            <span className="font-display text-[40px] leading-[1.1] tracking-[-0.03em]">{t.price}</span>
            <span className={`text-[15px] ${dark ? 'text-white/50' : 'text-[var(--text-secondary)]'}`}>/month</span>
          </>
        )}
      </div>
      <p className={`mt-2 text-[13px] leading-[1.4] ${dark ? 'text-white/65' : 'text-[var(--text-secondary)]'}`}>{t.description}</p>
      {t.note && <p className={`mt-1.5 text-[12.5px] leading-[1.4] ${dark ? 'text-white/55' : 'text-[var(--text-secondary)]/80'}`}>{t.note}</p>}
      <div className="mt-5">{choose(t, dark)}</div>
      <ul className="mt-5 flex flex-col gap-2">
        {prevOf(t) && (
          <li className={`text-[13.5px] leading-[1.4] ${dark ? 'text-white/75' : 'text-[var(--text-secondary)]'}`}>
            <b className={`font-semibold ${dark ? 'text-white' : 'text-[var(--text-primary)]'}`}>Everything in {prevOf(t)!.name}</b>, plus:
          </li>
        )}
        {t.features.map((f) => <Feature key={f} text={f} dark={dark} />)}
      </ul>
    </div>
  );

  return (
    <div className={`${siteFontClass} min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]`}>
      <SiteHeader />

      <section className="px-4 pt-28 sm:px-8 sm:pt-36">
        <div className="mx-auto max-w-[1180px] text-center">
          <h1 className="font-display text-[40px] leading-[1.05] tracking-[-0.03em] sm:text-[64px]">
            Pick the plan that <em className="italic">fits</em> your business
          </h1>
          <p className="mx-auto mt-4 max-w-[52ch] text-[16px] text-[var(--text-secondary)] sm:text-[18px]">
            Every plan includes the unified customer inbox and an AI reply assistant. Cancel any time.
          </p>
        </div>


        {/* Flat, even row of plan cards */}
        <div className="mx-auto mt-10 grid max-w-[1040px] grid-cols-1 gap-5 lg:grid-cols-3">
          {TIERS.map((t) => (
            <div
              key={t.name}
              className={`relative rounded-[20px] border p-5 shadow-card ${
                t.highlight ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-white' : 'border-[var(--border-default)] bg-[var(--bg-card)]'
              }`}
            >
              {t.highlight && <span className="absolute -top-3 left-5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">Most popular</span>}
              <Plan t={t} dark={t.highlight} />
            </div>
          ))}
        </div>

        {/* Promises — same compact grid-of-rows pattern as the homepage's capability strip */}
        <div className="mx-auto mt-10 grid max-w-[1040px] grid-cols-1 gap-px overflow-hidden rounded-[20px] border border-[var(--border-default)] bg-[var(--border-default)] sm:grid-cols-3">
          {PROMISES.map(([Icon, title, text]) => (
            <div key={title} className="flex gap-3 bg-[var(--bg-card)] p-5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--bg-page)]"><Icon className="h-4.5 w-4.5" strokeWidth={1.8} /></span>
              <div><div className="text-[14.5px] font-medium">{title}</div><p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{text}</p></div>
            </div>
          ))}
        </div>
      </section>

      {/* One place, not six tools */}
      <section className="mx-auto mt-24 max-w-[1180px] px-4 sm:px-8">
        <div className="rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)] p-6 sm:p-10">
          <div className="grid grid-cols-1 items-center gap-8 sm:grid-cols-2">
            <div>
              <h2 className="font-display text-[28px] leading-[1.1] tracking-[-0.02em] sm:text-[34px]">One place,<br />not six tools.</h2>
              <p className="mt-3 max-w-[40ch] text-[14px] text-[var(--text-secondary)]">Chat, calendar, contacts, broadcasts, payments and analytics, all filed into one {PRODUCT.name} inbox.</p>
            </div>
            <div className="flex items-center justify-around gap-6 text-center">
              <div>
                <div className="text-[12.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-secondary)]">With {PRODUCT.name}</div>
                <div className="mt-2 font-display text-[40px] tracking-[-0.03em]"><span className="text-[16px] text-[var(--text-secondary)]">SGD </span>{(TIERS.find((t) => t.highlight) ?? TIERS[0])!.price}<span className="text-[16px] text-[var(--text-secondary)]">/mo</span></div>
              </div>
              <div>
                <div className="text-[12.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-secondary)]">Instead of</div>
                <div className="mt-2 font-display text-[40px] tracking-[-0.02em] text-[var(--text-secondary)] line-through">6 tools</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto mt-24 max-w-[760px] px-4 sm:px-8">
        <h2 className="text-center font-display text-[28px] tracking-[-0.02em] sm:text-[34px]">Questions people ask</h2>
        <div className="mt-8 rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)]">
          {FAQS.map((f, i) => {
            const open = openFaq === i;
            return (
              <div key={f.q} className="border-b border-[var(--border-default)] px-5 last:border-b-0">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`faq-${i}`}
                  onClick={() => setOpenFaq(open ? null : i)}
                  className="flex w-full items-center justify-between gap-4 py-4 text-left text-[14.5px] font-medium"
                >
                  {f.q}
                  <ChevronDown className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-300 ${open ? 'rotate-180' : ''}`} strokeWidth={1.8} />
                </button>
                <div id={`faq-${i}`} role="region" inert={!open} className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                  <div className="overflow-hidden">
                    <p className="pb-4 pr-8 text-[13.5px] leading-[1.5] text-[var(--text-secondary)]">{f.a}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <ClosingCta
        title={<>Your customers are already talking. <em className="italic">Answer</em> them.</>}
        primary={{ href: '#top', label: 'Choose a plan' }}
      />

      <SiteFooter />
    </div>
  );
}
