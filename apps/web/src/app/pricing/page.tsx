'use client';

import { useEffect, useState } from 'react';
import {
  AudioLines, BarChart3, Check, ChevronDown, CreditCard, Crown, Database, Facebook, Headset,
  MapPin, Megaphone, MessageCircle, Palette, Plug, RefreshCw, ScrollText, ShieldCheck, Sparkles, Bot, BookOpen, Building2, Share2, ChartNoAxesCombined, Sprout, TrendingUp,
} from 'lucide-react';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ClosingCta } from '@/components/site/ClosingCta';
import { siteFontClass } from '@/components/site/fonts';
import { Tabs } from '@/components/ui/Tabs';
import { SUPPORT_EMAIL } from '@/lib/siteConfig';
import { PRODUCT } from '@/config/InfAIraSocial';

type Tier = {
  name: string;
  price: number;
  cycle: string;
  description: string;
  features: string[];
  highlight?: boolean;
};

// Shown only if /api/v1/public/platform/plans is unavailable.
const FALLBACK_TIERS: Tier[] = [
  {
    name: 'Starter',
    price: 49,
    cycle: 'monthly',
    description: 'For a single location getting started with an AI-powered inbox.',
    features: ['1 connected location', 'AI reply assistant', 'Basic FAQ knowledge base', 'WhatsApp & Instagram DMs', 'Email support'],
  },
  {
    name: 'Grow',
    price: 99,
    cycle: 'monthly',
    description: 'For growing teams that want full automation and payments.',
    features: ['Up to 3 connected locations', 'Advanced AI conversations', 'Unlimited FAQ uploads', 'Stripe payments', 'WhatsApp, Instagram & Facebook DMs'],
    highlight: true,
  },
  {
    name: 'Scale',
    price: 199,
    cycle: 'monthly',
    description: 'For multi-location brands running every branch from one place.',
    features: ['Unlimited locations', 'Custom AI voice tuning', 'Multi-agent broadcasts', 'Performance dashboards', 'CRM sync & exports'],
  },
  {
    name: 'Enterprise',
    price: 399,
    cycle: 'monthly',
    description: 'Bespoke setup, dedicated hosting and support for large organisations.',
    features: ['Custom SLA agreements', 'Dedicated database instance', 'Custom integration development', 'White-label dashboard option', '24/7 dedicated phone support'],
  },
];

const PROMISES: [React.ElementType, string, string][] = [
  [RefreshCw, 'Flexible', 'Upgrade, downgrade or cancel any time. No lock-in.'],
  [CreditCard, 'Secure payments', 'Checkout and billing are handled securely by Stripe.'],
  [Sparkles, 'Fast set-up', 'Upload your FAQs and your AI agents can use them straight away.'],
];

// Compare-plans matrix, built from each plan's feature list (plans are cumulative: "Everything in X, plus").
// Shown only while the live plans are exactly these four, so it can't drift from what the API sells.
const COMPARE_PLANS = ['Starter', 'Grow', 'Scale', 'Enterprise'];
const PLAN_ICON: Record<string, React.ElementType> = { Starter: Sprout, Grow: TrendingUp, Scale: Building2, Enterprise: Crown };
type Cell = string | boolean;
type Row = { icon: React.ElementType; label: string; hint: string; cells: [Cell, Cell, Cell, Cell] };
const COMPARE: { group: string; icon: React.ElementType; rows: Row[] }[] = [
  { group: 'Channels & locations', icon: Share2, rows: [
    { icon: MapPin, label: 'Connected locations', hint: 'Store, branch or office locations', cells: ['1', 'Up to 3', 'Unlimited', 'Unlimited'] },
    { icon: MessageCircle, label: 'WhatsApp & Instagram DMs', hint: 'Automate and manage conversations', cells: [true, true, true, true] },
    { icon: Facebook, label: 'Facebook DMs', hint: 'Bring all your messages together', cells: [false, true, true, true] },
  ] },
  { group: 'AI agents', icon: Sparkles, rows: [
    { icon: Bot, label: 'AI replies', hint: 'Smart, on-brand responses', cells: ['Assistant', 'Advanced', 'Advanced', 'Advanced'] },
    { icon: BookOpen, label: 'FAQ knowledge base', hint: 'Train with your business data', cells: ['Basic', 'Unlimited', 'Unlimited', 'Unlimited'] },
    { icon: AudioLines, label: 'Custom AI voice tuning', hint: 'Your brand, your voice', cells: [false, false, true, true] },
  ] },
  { group: 'Growth tools', icon: ChartNoAxesCombined, rows: [
    { icon: CreditCard, label: 'Stripe payments', hint: 'Take deposits and payments in chat', cells: [false, true, true, true] },
    { icon: Megaphone, label: 'Multi-agent broadcasts', hint: 'Message whole segments at once', cells: [false, false, true, true] },
    { icon: BarChart3, label: 'Performance dashboards', hint: 'Replies, bookings and revenue at a glance', cells: [false, false, true, true] },
    { icon: RefreshCw, label: 'CRM sync & exports', hint: 'Keep your CRM up to date', cells: [false, false, true, true] },
  ] },
  { group: 'Support & security', icon: ShieldCheck, rows: [
    { icon: Headset, label: 'Support', hint: 'How you reach our team', cells: ['Email', 'Email', 'Email', '24/7 phone'] },
    { icon: ScrollText, label: 'Custom SLA agreements', hint: 'Agreed response and uptime terms', cells: [false, false, false, true] },
    { icon: Database, label: 'Dedicated database instance', hint: 'Your data on its own instance', cells: [false, false, false, true] },
    { icon: Plug, label: 'Custom integration development', hint: 'Connected to your own systems', cells: [false, false, false, true] },
    { icon: Palette, label: 'White-label dashboard option', hint: 'Your brand on the dashboard', cells: [false, false, false, true] },
  ] },
];

const FAQS = [
  { q: 'Can I change or cancel my plan later?', a: 'Yes. Upgrade, downgrade or cancel any time. Your conversations and contacts stay with you when you switch.' },
  { q: 'Which channels can I connect?', a: 'WhatsApp, Instagram and Facebook Messenger, depending on your plan. Each plan above lists the channels it includes.' },
  { q: 'How quickly can my AI agent start replying?', a: 'As soon as you upload your FAQs. They’re ready for your agents instantly, so you can go live the same day.' },
  { q: 'How are payments handled?', a: 'Checkout and billing are processed securely by Stripe. We never see or store your card details.' },
  { q: 'Not sure which plan fits?', a: `Tell us how many locations and channels you run and we’ll recommend the right setup. Email ${SUPPORT_EMAIL}.` },
];

/** One plan's value for one row of the plan comparison: a tick, a dash or a few words. */
function CompareValue({ value }: { value: Cell }) {
  if (value === true) return <Check className="mx-auto h-4 w-4 text-emerald-600" strokeWidth={2.2} aria-label="Included" />;
  if (value === false) return <span className="text-[14px] text-[var(--text-secondary)]/50" aria-label="Not included">—</span>;
  return <>{value}</>;
}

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
  const [loadingTier, setLoadingTier] = useState<string | null>(null);
  const [tiers, setTiers] = useState<Tier[]>(FALLBACK_TIERS);
  const [error, setError] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [compared, setCompared] = useState<string | null>(null); // the plan the phone comparison shows

  useEffect(() => {
    // Non-OK responses (e.g. the API being down returns plain-text "Internal Server Error")
    // must not be parsed as JSON; the built-in FALLBACK_TIERS stay on screen instead.
    fetch('/api/v1/public/platform/plans')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`plans request failed: HTTP ${res.status}`))))
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) setTiers(data);
      })
      .catch((err) => console.warn('Using built-in pricing plans:', err));
  }, []);

  const handleSelectPlan = async (tierName: string) => {
    setLoadingTier(tierName);
    setError(null);
    try {
      const res = await fetch('/api/v1/public/platform/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: tierName }),
      });
      if (!res.ok) throw new Error('Failed to create checkout session');
      const data = await res.json();
      if (data.url) window.location.href = data.url;
    } catch (e) {
      console.error(e);
      setError('We couldn’t start checkout. Please try again, or contact us if it keeps happening.');
    } finally {
      setLoadingTier(null);
    }
  };

  const per = (t: Tier) => (t.cycle?.toLowerCase() === 'one-time' ? 'one-time' : '/mo');
  const prevOf = (t: Tier) => tiers[tiers.indexOf(t) - 1];

  const choose = (t: Tier, dark?: boolean) => (
    <button
      onClick={() => handleSelectPlan(t.name)}
      disabled={loadingTier !== null}
      className={`inline-flex h-10 w-full items-center justify-center rounded-full px-6 text-[14px] font-medium disabled:opacity-50 ${
        dark ? 'bg-white text-[var(--text-primary)]' : 'bg-[var(--text-primary)] text-white'
      }`}
    >
      {loadingTier === t.name ? 'Opening checkout…' : 'Get started'}
    </button>
  );

  // Below 1024px the comparison shows one plan at a time: the highlighted one until another is picked.
  const shown = tiers.find((t) => t.name === compared) ?? tiers.find((t) => t.highlight) ?? tiers[0]!;
  const shownIndex = tiers.indexOf(shown);

  const Plan = ({ t, dark }: { t: Tier; dark?: boolean }) => (
    <div className="flex h-full flex-col">
      <span className="text-[13px] font-medium uppercase tracking-[0.04em] text-[var(--text-secondary)]">{t.name}</span>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="font-display text-[40px] leading-[1.1] tracking-[-0.03em]">${t.price}</span>
        <span className={`text-[15px] ${dark ? 'text-white/50' : 'text-[var(--text-secondary)]'}`}>{per(t)}</span>
      </div>
      <p className={`mt-2 min-h-[40px] text-[13px] leading-[1.4] ${dark ? 'text-white/65' : 'text-[var(--text-secondary)]'}`}>{t.description}</p>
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
            Every plan includes the unified inbox and AI agents. Billed monthly, cancel any time.
          </p>
        </div>

        {error && <p role="alert" className="mx-auto mt-6 max-w-[640px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] px-5 py-3 text-center text-[13px] text-rose-700">{error}</p>}

        {/* Flat, even row of plan cards */}
        <div className="mx-auto mt-10 grid max-w-[1180px] grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {tiers.map((t) => (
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
        <div className="mx-auto mt-10 grid max-w-[1180px] grid-cols-1 gap-px overflow-hidden rounded-[20px] border border-[var(--border-default)] bg-[var(--border-default)] sm:grid-cols-3">
          {PROMISES.map(([Icon, title, text]) => (
            <div key={title} className="flex gap-3 bg-[var(--bg-card)] p-5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--bg-page)]"><Icon className="h-4.5 w-4.5" strokeWidth={1.8} /></span>
              <div><div className="text-[14.5px] font-medium">{title}</div><p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{text}</p></div>
            </div>
          ))}
        </div>
      </section>

      {/* Compare plans */}
      {tiers.map((t) => t.name).join() === COMPARE_PLANS.join() && (
        <section className="mx-auto mt-24 max-w-[1180px] px-4 sm:px-8">
          <div className="text-center">
            <span className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Compare</span>
            <h2 className="mt-3 font-display text-[28px] tracking-[-0.02em] sm:text-[34px]">What each plan includes</h2>
          </div>

          <div className="mt-10 hidden overflow-x-auto rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)] lg:block">
            <table className="w-full min-w-[800px] table-fixed border-collapse text-[13.5px]">
              <thead>
                <tr className="border-b border-[var(--border-default)]">
                  <th className="w-[30%] px-5 py-4 text-left align-bottom font-normal text-[var(--text-secondary)]">Feature</th>
                  {tiers.map((t) => {
                    const Icon = PLAN_ICON[t.name] ?? Sprout;
                    return (
                      <th key={t.name} className="relative w-[17.5%] border-l border-[var(--border-default)] px-4 py-4 text-left align-bottom font-normal">
                        {t.highlight && <span className="absolute -top-2.5 right-3 rounded-full bg-[var(--text-primary)] px-2 py-0.5 text-[10px] font-semibold text-white">Popular</span>}
                        <Icon className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.8} />
                        <div className="mt-1.5 text-[14px] font-medium">{t.name}</div>
                        <div className="text-[12px] text-[var(--text-secondary)]">${t.price}/mo</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              {COMPARE.map((g) => (
                <tbody key={g.group}>
                  <tr>
                    <td colSpan={5} className="bg-[var(--bg-page)] px-5 py-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--text-secondary)]">
                      <span className="flex items-center gap-2"><g.icon className="h-3.5 w-3.5" />{g.group}</span>
                    </td>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={r.label} className="border-b border-[var(--border-default)] last:border-b-0">
                      <td className="px-5 py-3.5 text-left">
                        <div className="text-[13.5px] font-medium">{r.label}</div>
                        <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">{r.hint}</div>
                      </td>
                      {r.cells.map((c, i) => (
                        <td key={i} className="border-l border-[var(--border-default)] px-4 py-3.5 text-center">
                          <CompareValue value={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>

          {/* Below 1024px: one plan's values beside each feature, with a sticky plan switcher at the bottom. */}
          <div className="mx-auto mt-8 max-w-[640px] lg:hidden">
            <div className="rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)] px-4 py-1">
              {COMPARE.map((g) => (
                <div key={g.group}>
                  <div className="mt-2 flex items-center gap-2 rounded-lg bg-[var(--bg-page)] px-3 py-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--text-secondary)]">
                    <g.icon className="h-3.5 w-3.5" />{g.group}
                  </div>
                  <ul>
                    {g.rows.map((r) => (
                      <li key={r.label} className="flex items-center gap-3 border-b border-[var(--border-default)] px-1 py-3 last:border-b-0">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13.5px] font-medium">{r.label}</span>
                          <span className="mt-0.5 block text-[12px] text-[var(--text-secondary)]">{r.hint}</span>
                        </span>
                        <span className="min-w-6 shrink-0 text-center text-[13.5px]"><CompareValue value={r.cells[shownIndex]!} /></span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="sticky bottom-[max(12px,env(safe-area-inset-bottom))] z-20 mt-3 rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)] p-2 shadow-card">
              <Tabs<string> label="Plan to compare" size="lg" className="w-full [&>button]:flex-1 [&>button]:justify-center [&>button]:px-1" value={shown.name} onChange={setCompared} items={tiers.map((t) => ({ key: t.name, label: t.name }))} />
              {error && <p role="alert" className="mt-2 rounded-2xl border border-[var(--border-default)] px-4 py-2 text-[12.5px] text-rose-700">{error}</p>}
              <button
                type="button" onClick={() => handleSelectPlan(shown.name)} disabled={loadingTier !== null}
                className="mt-2 flex h-11 w-full items-center justify-between gap-3 rounded-full bg-[var(--text-primary)] px-5 text-[14px] font-medium text-white disabled:opacity-50"
              >
                <span>{loadingTier === shown.name ? 'Opening checkout…' : 'Get started'}</span>
                <span className="text-[13px] tabular-nums text-white/70">${shown.price}{per(shown)}</span>
              </button>
            </div>
          </div>
        </section>
      )}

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
                <div className="mt-2 font-display text-[40px] tracking-[-0.03em]">${(tiers.find((t) => t.highlight) ?? tiers[0])!.price}<span className="text-[16px] text-[var(--text-secondary)]">/mo</span></div>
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
