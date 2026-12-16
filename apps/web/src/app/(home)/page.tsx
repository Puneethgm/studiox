// Landing page. Opens with what the platform covers (highlights), then walks the AI conversation,
// the problem it solves, how it works and the features, in plain language for studio owners.
// Server component: nothing here needs client state. Pricing and About are their own pages (/pricing, /about).

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight, BarChart3, CalendarDays, Check, Clock, CreditCard, EyeOff, Hourglass, Heart, Inbox, LayoutGrid,
  Layers, Lock, MessageCircle, ShieldCheck, Smartphone, Sparkles, SquareKanban,
} from 'lucide-react';
import { Avatar } from '@/components/site/Avatar';
import { ChannelIcon } from '@/components/site/ChannelIcon';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ClosingCta } from '@/components/site/ClosingCta';
import { Reveal } from '@/components/site/Reveal';
import { siteFontClass } from '@/components/site/fonts';

/* ── small building blocks ─────────────────────────────────────────────────── */

const WRAP = 'mx-auto w-full max-w-[1200px] px-4 sm:px-8';
const CARD = 'rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)]';
const SECTION_Y = 'py-16 sm:py-24 lg:py-28';

function Eyebrow({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <span className={`text-[12px] font-semibold uppercase tracking-[0.12em] text-site-accent ${className}`}>{children}</span>;
}

function H2({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <h2 className={`mt-3 font-display text-[32px] leading-[1.08] tracking-[-0.025em] sm:text-[44px] lg:text-[52px] ${className}`}>{children}</h2>;
}

function IconTile({ icon: Icon, className = '' }: { icon: React.ElementType; className?: string }) {
  return (
    <span className={`grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[11px] bg-site-accent/10 text-site-accent ${className}`}>
      <Icon className="h-5 w-5" strokeWidth={1.8} />
    </span>
  );
}

function Pill({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${className}`}>{children}</span>;
}

/** One person, for the "6 of 10 are lost" row. */
function Person({ lost }: { lost?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`h-7 w-7 shrink-0 sm:h-[34px] sm:w-[34px] ${lost ? 'opacity-25' : ''}`} aria-hidden="true">
      <circle cx="12" cy="8" r="4" fill="currentColor" />
      <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" fill="currentColor" />
    </svg>
  );
}

/* ── content ──────────────────────────────────────────────────────────────── */

const HIGHLIGHTS: [React.ElementType, string, string][] = [
  [Inbox, 'Unified inbox', 'WhatsApp, Instagram, Facebook, LINE, Telegram and SMS in one thread per customer.'],
  [Sparkles, 'AI conversations', 'Friendly replies in under 30 seconds, in your studio’s voice, day and night.'],
  [SquareKanban, 'Lead pipeline', 'Every enquiry scored and tracked, from first message to new member.'],
  [CalendarDays, 'Campaigns & planner', 'AI-written posts and offers, scheduled across every channel in one calendar.'],
  [BarChart3, 'Analytics', 'Live conversions, which channel pays off, revenue forecasts and churn warnings.'],
  [Heart, 'Member retention', 'Birthday rewards and win-back messages that keep people coming back.'],
  [LayoutGrid, 'Multi-studio', 'One login for every location, each with its own brand, data and billing.'],
  [CreditCard, 'Billing & payments', 'Stripe payments, trial packages and recurring memberships built in.'],
];

type Chip = { label: string; unread?: number; left: string; top: string; rotate: string };
const CHAOS: Chip[] = [
  { label: 'WhatsApp', unread: 12, left: '2%', top: '4%', rotate: '-rotate-6' },
  { label: 'Instagram', unread: 8, left: '46%', top: '0%', rotate: 'rotate-[5deg]' },
  { label: 'Facebook', unread: 5, left: '56%', top: '24%', rotate: '-rotate-[4deg]' },
  { label: 'Email', unread: 23, left: '0%', top: '30%', rotate: 'rotate-[4deg]' },
  { label: 'Spreadsheet CRM', left: '28%', top: '48%', rotate: '-rotate-3' },
  { label: 'Billing', left: '2%', top: '68%', rotate: 'rotate-6' },
  { label: 'Analytics', left: '50%', top: '70%', rotate: '-rotate-[5deg]' },
];

const PAINS: [React.ElementType, string, string][] = [
  [Layers, 'Too many apps', 'WhatsApp, Instagram, Facebook, email, billing and spreadsheets. All separate, none talking to each other.'],
  [Clock, 'Leads go cold', 'Slow, manual replies mean interested people lose patience and sign up somewhere else.'],
  [Hourglass, 'Admin eats your day', 'Managers spend about 70% of their time on repetitive tasks instead of looking after members.'],
  [EyeOff, 'Guessing, not knowing', 'No single view of leads, campaigns or revenue, so decisions come down to gut feel.'],
];

type Row = { name: string; channel: 'WhatsApp' | 'Instagram' | 'Facebook' | 'Telegram' | 'LINE'; msg: string; status: string; tone: string };
const INBOX: Row[] = [
  { name: 'Maya C.', channel: 'Instagram', msg: 'Is the 6pm HIIT class full?', status: 'AI replied', tone: 'bg-site-accent/10 text-site-accent-dk' },
  { name: 'Daniel O.', channel: 'WhatsApp', msg: 'Can I try a free class first?', status: 'Trial booked', tone: 'bg-site-mint text-emerald-900' },
  { name: 'Priya N.', channel: 'Facebook', msg: 'What are your membership prices?', status: 'AI replied', tone: 'bg-site-accent/10 text-site-accent-dk' },
  { name: 'Lucas S.', channel: 'Telegram', msg: 'Do you have parking nearby?', status: 'New', tone: 'bg-zinc-100 text-zinc-700' },
  { name: 'Amara D.', channel: 'LINE', msg: 'Can I freeze my membership for a month?', status: 'Needs you', tone: 'bg-site-butter text-amber-900' },
];

const TRUST: [React.ElementType, string, string][] = [
  [Lock, 'Only the right people get in', 'Role-based access, two-step login and a record of who did what.'],
  [LayoutGrid, 'Every studio kept separate', 'One studio can never see another studio’s customers or messages.'],
  [ShieldCheck, 'Encrypted and backed up', 'Sensitive keys and WhatsApp sessions are encrypted, with backups stored safely offsite.'],
  [MessageCircle, 'AI with good manners', 'Your team can pause it anytime, it is capped at 30 replies a day, and it stops the moment someone says STOP.'],
];

const JOURNEY: [string, string][] = [
  ['First message', 'Instant, friendly reply'],
  ['Trial class', 'Booked and reminded'],
  ['New member', 'Welcomed and tracked'],
  ['Keeps coming', 'Birthdays and rewards'],
  ['Win-back', 'Re-open quiet leads'],
];

/* ── page ─────────────────────────────────────────────────────────────────── */

export default function LandingPage() {
  return (
    <div className={`${siteFontClass} min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]`}>
      <Reveal />
      <SiteHeader />

      {/* 1 · Highlights: everything a studio needs */}
      <section className="px-4 pt-28 sm:px-8 sm:pt-36">
        <div className="mx-auto max-w-[1200px]">
          <div data-reveal className="mx-auto max-w-[840px] text-center">
            <Eyebrow>The all-in-one platform for fitness studios</Eyebrow>
            <h1 className="mt-4 font-display text-[40px] leading-[1.02] tracking-[-0.03em] sm:text-[64px] lg:text-[72px]">
              Everything your studio needs. <em className="italic text-site-accent">One platform.</em>
            </h1>
            <p className="mx-auto mt-5 max-w-[40em] text-[18px] leading-[1.55] text-[var(--text-secondary)] sm:text-[20px]">
              Conversations, leads, campaigns, members, revenue and locations, all working from the same information. One login, one source of truth.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link href="/pricing" className="inline-flex h-12 items-center gap-2 rounded-full bg-site-ink px-7 text-[15px] font-medium text-white transition-all hover:-translate-y-0.5 hover:bg-site-accent">
                Start your trial <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/#how" className="inline-flex h-12 items-center rounded-full border border-[var(--border-default)] bg-white px-7 text-[15px] font-medium transition-transform hover:-translate-y-0.5">
                See how it works
              </Link>
            </div>
          </div>

          <div data-stagger className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {HIGHLIGHTS.map(([Icon, title, text]) => (
              <div key={title} className={`${CARD} p-5`}>
                <div className="flex items-center gap-3">
                  <IconTile icon={Icon} />
                  <div className="text-[17px] font-medium leading-tight">{title}</div>
                </div>
                <p className="mt-3 text-[14px] leading-[1.5] text-[var(--text-secondary)]">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2 · AI conversations */}
      <section className="px-4 pb-16 pt-16 sm:px-8 sm:pb-20 sm:pt-24">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-12">
          <div data-reveal className="min-w-0 flex-[1_1_440px]">
            <Eyebrow>AI conversations</Eyebrow>
            <h2 className="mt-4 font-display text-[36px] leading-[1.04] tracking-[-0.03em] sm:text-[52px] lg:text-[60px]">
              Never lose a lead to a <em className="italic text-site-accent">slow reply</em> again.
            </h2>
            <p className="mt-5 max-w-[34em] text-[18px] leading-[1.55] text-[var(--text-secondary)] sm:text-[20px]">
              It answers your WhatsApp, Instagram and Facebook messages in under 30 seconds, keeps track of every enquiry, and helps you fill your classes. All from one screen.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/pricing" className="inline-flex h-12 items-center gap-2 rounded-full bg-site-ink px-7 text-[15px] font-medium text-white transition-all hover:-translate-y-0.5 hover:bg-site-accent">
                Start your trial <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/#how" className="inline-flex h-12 items-center rounded-full border border-site-ink px-7 text-[15px] font-medium transition-colors hover:bg-white">
                See how it works
              </Link>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-7 gap-y-3 text-[14px] text-[var(--text-secondary)]">
              {['Replies in under 30 seconds', 'Works day and night', 'Your team can step in anytime'].map((t) => (
                <li key={t} className="inline-flex items-center gap-2"><Check className="h-[18px] w-[18px] text-site-accent" strokeWidth={2} />{t}</li>
              ))}
            </ul>
          </div>

          {/* Phone with a real-looking chat */}
          <div data-reveal className="relative mx-auto h-[580px] max-w-[520px] flex-[1_1_400px]" aria-label="Illustration: a studio chat where the AI books a class">
            <div className="absolute inset-0 rounded-[44px] bg-site-accent/10" />
            <div className="absolute left-1/2 top-8 h-[516px] w-[292px] -translate-x-1/2 rounded-[40px] bg-site-ink p-2.5">
              <div className="flex h-full flex-col overflow-hidden rounded-[30px] bg-[#efeae2]">
                <div className="flex items-center gap-2.5 border-b border-[var(--border-default)] bg-white px-4 py-3.5">
                  <span className="grid h-[34px] w-[34px] place-items-center rounded-full bg-site-accent text-[14px] font-semibold text-white">IF</span>
                  <div><div className="text-[14px] font-semibold leading-tight">Iron &amp; Flow Studio</div><div className="text-[11px] text-[var(--text-secondary)]">Online now</div></div>
                </div>
                <div className="flex flex-col gap-2.5 p-3.5 text-[13.5px] leading-[1.4]">
                  <div className="max-w-[82%] self-start rounded-2xl rounded-bl-[4px] bg-white px-3 py-2.5">Hi! Do you have a beginner yoga class tomorrow morning?</div>
                  <div className="max-w-[86%] self-end rounded-2xl rounded-br-[4px] bg-site-accent/10 px-3 py-2.5">
                    <div className="mb-0.5 text-[10.5px] font-semibold text-site-accent">AI assistant · replied in 6 seconds</div>
                    Hi Maya! Yes, Beginner Flow is at 8:30am. Want me to save you a spot?
                  </div>
                  <div className="max-w-[60%] self-start rounded-2xl rounded-bl-[4px] bg-white px-3 py-2.5">Yes please!</div>
                  <div className="max-w-[86%] self-end rounded-2xl rounded-br-[4px] bg-site-accent/10 px-3 py-2.5">You’re booked for 8:30am. See you there!</div>
                </div>
              </div>
            </div>
            <div className="absolute left-0 top-3 z-[2] rounded-[14px] border border-[var(--border-default)] bg-white px-3.5 py-2.5 text-[13px] font-medium shadow-[0_8px_24px_rgba(18,19,24,.08)]"><span className="mr-2 inline-block h-2 w-2 rounded-full bg-emerald-600" />New lead from Instagram</div>
            <div className="absolute right-0 top-[250px] z-[2] rounded-[14px] border border-[var(--border-default)] bg-white px-3.5 py-2.5 text-[13px] font-medium shadow-[0_8px_24px_rgba(18,19,24,.08)]"><span className="mr-2 inline-block h-2 w-2 rounded-full bg-site-accent" />Class booked</div>
            <div className="absolute bottom-14 left-0 z-[2] rounded-[14px] border border-[var(--border-default)] bg-white px-3.5 py-2.5 text-[13px] font-medium shadow-[0_8px_24px_rgba(18,19,24,.08)]"><span className="mr-2 inline-block h-2 w-2 rounded-full bg-blue-600" />Reply sent in 6 seconds</div>
          </div>
        </div>
      </section>

      {/* 3 · Channels */}
      <section className="border-y border-[var(--border-default)] bg-white">
        <div className={`${WRAP} flex flex-wrap items-center justify-center gap-x-8 gap-y-4 py-7`}>
          <span className="text-[14px] text-[var(--text-secondary)]">Talks to your customers on</span>
          {(['WhatsApp', 'Instagram', 'Facebook', 'Messenger', 'Telegram'] as const).map((c) => (
            <span key={c} className="inline-flex items-center gap-2 text-[15px] font-medium"><ChannelIcon channel={c} size={26} />{c}</span>
          ))}
          <span className="inline-flex items-center gap-2 text-[15px] font-medium"><MessageCircle className="h-6 w-6" strokeWidth={1.6} />LINE</span>
          <span className="inline-flex items-center gap-2 text-[15px] font-medium"><Smartphone className="h-6 w-6" strokeWidth={1.6} />SMS</span>
        </div>
      </section>

      {/* 4 · The problem */}
      <section id="problem" className={`scroll-mt-28 bg-site-ink text-white ${SECTION_Y}`}>
        <div className={WRAP}>
          <div data-reveal>
            <Eyebrow className="!text-site-accent-lt">The problem</Eyebrow>
            <H2 className="max-w-[15em] text-white">Running a studio shouldn’t mean running <em className="italic text-site-accent-lt">seven different apps.</em></H2>
            <p className="mt-4 max-w-[36em] text-[18px] leading-[1.55] text-white/70">Messages arrive everywhere, replies are slow, and nobody has the full picture. Here is what that costs you.</p>
          </div>

          <div className="mt-14 flex flex-wrap items-center gap-14">
            <div className="relative min-h-[380px] max-w-[520px] flex-[1_1_380px]" aria-label="Illustration: seven apps, each with unread messages">
              {CHAOS.map((c) => (
                <div key={c.label} style={{ left: c.left, top: c.top }} className={`absolute rounded-[14px] border border-white/20 bg-white/10 px-4 py-3 text-[15px] ${c.rotate}`}>
                  {c.label}
                  {c.unread && <span className="ml-1.5 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">{c.unread}</span>}
                </div>
              ))}
            </div>
            <div className="min-w-0 flex-[1_1_380px]">
              <div className="font-display text-[72px] leading-[.95] tracking-[-0.04em] text-site-accent-lt sm:text-[96px] lg:text-[112px]">60%</div>
              <div className="mt-2 max-w-[20em] text-[22px] leading-[1.35]">of leads drop off because the reply came too late.</div>
              <div className="mt-7 flex gap-1 sm:gap-1.5" role="img" aria-label="Out of 10 enquiries, 6 are lost">
                {Array.from({ length: 10 }, (_, i) => <Person key={i} lost={i >= 4} />)}
              </div>
              <div className="mt-3 text-[14px] text-white/70">Out of every 10 enquiries, about 6 walk away before anyone answers.</div>
            </div>
          </div>

          <div data-stagger className="mt-16 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {PAINS.map(([Icon, title, text]) => (
              <div key={title} className="rounded-[20px] border border-white/10 bg-white/5 p-6">
                <Icon className="h-7 w-7 text-site-accent-lt" strokeWidth={1.8} />
                <div className="mt-4 text-[18px] font-medium">{title}</div>
                <p className="mt-2 text-[15px] leading-[1.5] text-white/70">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5 · The fix: one inbox */}
      <section className={`${WRAP} ${SECTION_Y}`}>
        <div data-reveal className="mx-auto max-w-[760px] text-center">
          <Eyebrow>The fix</Eyebrow>
          <H2>One screen. Every conversation. <em className="italic text-site-accent">Nothing missed.</em></H2>
          <p className="mt-4 text-[18px] leading-[1.55] text-[var(--text-secondary)]">Conversations, leads, campaigns and revenue finally live in one place, working from the same information. We call it going from chaos to command.</p>
        </div>
        <div data-reveal className={`${CARD} mx-auto mt-12 max-w-[860px] overflow-hidden shadow-[0_20px_60px_rgba(18,19,24,.08)]`}>
          <div className="flex items-center gap-2 border-b border-[var(--border-default)] bg-[var(--bg-page)] px-5 py-3.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#e5e0d8]" /><span className="h-2.5 w-2.5 rounded-full bg-[#e5e0d8]" /><span className="h-2.5 w-2.5 rounded-full bg-[#e5e0d8]" />
            <span className="ml-3 text-[13px] font-semibold">Inbox · all channels</span>
          </div>
          {INBOX.map((r) => (
            <div key={r.name} className="flex flex-wrap items-center gap-3 border-b border-[var(--border-default)] px-5 py-4 last:border-b-0">
              <Avatar name={r.name} size={38} />
              <div className="min-w-[220px] flex-1">
                <div className="flex items-center gap-2 text-[14px] font-semibold">
                  {r.name}
                  <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
                    {r.channel === 'LINE' ? <MessageCircle className="h-3 w-3" /> : <ChannelIcon channel={r.channel} size={12} />}{r.channel}
                  </span>
                </div>
                <div className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{r.msg}</div>
              </div>
              <Pill className={r.tone}>{r.status}</Pill>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-[13px] text-[var(--text-secondary)]">Example conversations. One thread per customer, whichever app they use.</p>
      </section>

      {/* 6 · How it works */}
      <section id="how" className={`scroll-mt-28 border-y border-[var(--border-default)] bg-white ${SECTION_Y}`}>
        <div className={WRAP}>
          <div data-reveal className="max-w-[720px]">
            <Eyebrow>How it works</Eyebrow>
            <H2>Three simple steps. <em className="italic text-site-accent">No tech skills needed.</em></H2>
          </div>
          <div data-stagger className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className={`${CARD} bg-[var(--bg-page)] p-6`}>
              <span className="grid h-10 w-10 place-items-center rounded-full bg-site-accent font-semibold text-white">1</span>
              <div className="mt-5 text-[22px] font-medium">Teach it your studio</div>
              <p className="mb-5 mt-2 text-[15px] leading-[1.55] text-[var(--text-secondary)]">Add your class times, prices and common questions once. It learns how your studio works and how you like to talk.</p>
              <div className="flex flex-col gap-2 text-[14px]">
                {['Class timetable', 'Prices and offers', 'Cancellation policy'].map((t) => (
                  <div key={t} className="flex justify-between rounded-xl border border-[var(--border-default)] bg-white px-3.5 py-2.5"><span>{t}</span><span className="font-semibold text-emerald-600">Added</span></div>
                ))}
              </div>
            </div>
            <div className={`${CARD} bg-[var(--bg-page)] p-6`}>
              <span className="grid h-10 w-10 place-items-center rounded-full bg-site-accent font-semibold text-white">2</span>
              <div className="mt-5 text-[22px] font-medium">It replies in seconds</div>
              <p className="mb-5 mt-2 text-[15px] leading-[1.55] text-[var(--text-secondary)]">Customers get a friendly, accurate answer in under 30 seconds, even at 2am on a Sunday.</p>
              <div className="flex items-center gap-4">
                <div className="grid h-28 w-28 place-items-center rounded-full border-8 border-site-accent/20 border-t-site-accent font-display text-[30px]">&lt;30s</div>
                <div className="text-[14px] leading-[1.5] text-[var(--text-secondary)]">Average time to a first reply</div>
              </div>
            </div>
            <div className={`${CARD} bg-[var(--bg-page)] p-6`}>
              <span className="grid h-10 w-10 place-items-center rounded-full bg-site-accent font-semibold text-white">3</span>
              <div className="mt-5 text-[22px] font-medium">You step in when it matters</div>
              <p className="mb-5 mt-2 text-[15px] leading-[1.55] text-[var(--text-secondary)]">Tricky or high-value chats go straight to your team with the full history, so nobody has to repeat themselves.</p>
              <div className="flex flex-wrap items-center gap-3">
                <Pill className="bg-site-accent/10 px-3.5 py-2 text-[13px] text-site-accent-dk">AI assistant</Pill>
                <ArrowRight className="h-6 w-6 text-[var(--text-secondary)]" strokeWidth={1.8} />
                <Pill className="bg-site-ink px-3.5 py-2 text-[13px] text-white">Your team</Pill>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7 · Features */}
      <section id="features" className={`${WRAP} scroll-mt-28 ${SECTION_Y}`}>
        <div data-reveal className="max-w-[720px]">
          <Eyebrow>What you get</Eyebrow>
          <H2>Everything a busy studio needs, <em className="italic text-site-accent">in plain English.</em></H2>
        </div>

        {/* Lead pipeline */}
        <div className="mt-16 flex flex-col items-center gap-14 lg:flex-row">
          <div data-reveal className="min-w-0 flex-1">
            <Eyebrow>Never lose a lead</Eyebrow>
            <h3 className="mt-3 font-display text-[28px] leading-[1.1] tracking-[-0.025em] sm:text-[40px]">Every enquiry lands on one simple board</h3>
            <p className="mt-4 text-[18px] leading-[1.55] text-[var(--text-secondary)]">The AI notices how keen each person is and sorts them for you. You always know who to call first. Drag a card to move someone along.</p>
          </div>
          <div data-reveal className={`${CARD} w-full min-w-0 flex-1 p-5`}>
            <div className="flex flex-wrap gap-3">
              {([
                ['Cold', 'bg-zinc-400', [['Sam K.', 'Asked about prices'], ['Lena W.', 'Liked a post']]],
                ['Warm', 'bg-amber-600', [['Maya C.', 'Asked about class times'], ['Tom R.', 'Opened your offer']]],
                ['Ready to buy', 'bg-emerald-600', [['Priya N.', 'Wants to book a trial']]],
              ] as [string, string, string[][]][]).map(([col, dot, cards]) => (
                <div key={col} className="min-w-[140px] flex-1 rounded-[14px] bg-[var(--bg-page)] p-3">
                  <div className="mb-2.5 flex items-center gap-2 text-[12px] font-semibold"><span className={`h-2 w-2 rounded-full ${dot}`} />{col}</div>
                  {cards.map(([n, t]) => (
                    <div key={n} className="mb-2 rounded-[10px] border border-[var(--border-default)] bg-white p-2.5 text-[13px] last:mb-0"><b className="font-semibold">{n}</b><br /><span className="text-[var(--text-secondary)]">{t}</span></div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Campaigns */}
        <div className="mt-24 flex flex-col items-center gap-14 lg:flex-row-reverse">
          <div data-reveal className="min-w-0 flex-1">
            <Eyebrow>Marketing without an agency</Eyebrow>
            <h3 className="mt-3 font-display text-[28px] leading-[1.1] tracking-[-0.025em] sm:text-[40px]">Plan your posts and promotions in one calendar</h3>
            <p className="mt-4 text-[18px] leading-[1.55] text-[var(--text-secondary)]">The AI writes captions and offers in your studio’s voice. Schedule across WhatsApp, Instagram and Facebook, then see at a glance what is live and what is coming next.</p>
          </div>
          <div data-reveal className={`${CARD} w-full min-w-0 flex-1 p-5`}>
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2"><div className="text-[14px] font-semibold">This week</div><Pill className="bg-site-accent/10 text-site-accent-dk">AI wrote these for you</Pill></div>
            <div className="flex flex-col gap-2.5">
              {([['MON', 'New beginner class', 'LIVE', 'bg-site-mint text-emerald-900'], ['WED', 'Member testimonial', 'SCHEDULED', 'bg-zinc-200 text-zinc-900'], ['FRI', 'Birthday reward drop', 'SCHEDULED', 'bg-zinc-200 text-zinc-900']] as const).map(([d, t, s, tone]) => (
                <div key={d} className="flex items-center gap-3.5 rounded-[14px] bg-[var(--bg-page)] p-3.5"><div className="w-9 text-[12px] font-semibold">{d}</div><div className="flex-1 text-[14px]">{t}</div><Pill className={tone}>{s}</Pill></div>
              ))}
            </div>
          </div>
        </div>

        {/* Retention */}
        <div className="mt-24 flex flex-col items-center gap-14 lg:flex-row">
          <div data-reveal className="min-w-0 flex-1">
            <Eyebrow>Keep members coming back</Eyebrow>
            <h3 className="mt-3 font-display text-[28px] leading-[1.1] tracking-[-0.025em] sm:text-[40px]">Stay in touch between visits, automatically</h3>
            <p className="mt-4 text-[18px] leading-[1.55] text-[var(--text-secondary)]">Send birthday wishes and rewards, and win back people who went quiet. Every message follows templates you approved, so it always sounds like you.</p>
          </div>
          <div data-reveal className="flex w-full min-w-0 flex-1 flex-col gap-4">
            <div className={`${CARD} p-5`}><Pill className="bg-site-blush text-pink-900">Birthday reward</Pill><p className="mt-3 text-[15px] leading-[1.5]">Happy birthday, Jess! Enjoy a free class on us this week. Just reply to book.</p></div>
            <div className={`${CARD} p-5`}><Pill className="bg-site-sky text-blue-900">Win-back</Pill><p className="mt-3 text-[15px] leading-[1.5]">Hi Sam, it’s been a while! Fancy a free session to get back into the groove?</p></div>
          </div>
        </div>

        {/* Analytics */}
        <div className="mt-24 flex flex-col items-center gap-14 lg:flex-row-reverse">
          <div data-reveal className="min-w-0 flex-1">
            <Eyebrow>Know what’s working</Eyebrow>
            <h3 className="mt-3 font-display text-[28px] leading-[1.1] tracking-[-0.025em] sm:text-[40px]">See which messages turn into members</h3>
            <p className="mt-4 text-[18px] leading-[1.55] text-[var(--text-secondary)]">Watch enquiries become trials and members in real time. Find out which channel brings your best leads, forecast next month, and spot members who may be about to leave.</p>
          </div>
          <div data-reveal className={`${CARD} w-full min-w-0 flex-1 p-5`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div className="text-[14px] font-semibold">From enquiry to member</div><span className="text-[12px] text-[var(--text-secondary)]">Sample data</span></div>
            <div className="flex flex-col gap-3 text-[13px]">
              {([['Enquiries', 'w-full', 'opacity-100'], ['Trials booked', 'w-[62%]', 'opacity-70'], ['New members', 'w-[38%]', 'opacity-45']] as const).map(([l, w, o]) => (
                <div key={l}><div className="mb-1">{l}</div><div className={`h-4 rounded-lg bg-site-accent ${w} ${o}`} /></div>
              ))}
            </div>
            <div className="mb-3.5 mt-5 border-t border-[var(--border-default)] pt-3.5 text-[13px] font-semibold">Where new members come from</div>
            <div className="flex flex-col gap-2 text-[13px]">
              {([['Instagram', 'w-[70%]'], ['WhatsApp', 'w-[52%]'], ['Facebook', 'w-[34%]']] as const).map(([l, w]) => (
                <div key={l} className="flex items-center gap-2.5"><span className="w-[86px]">{l}</span><div className={`h-2.5 rounded-[5px] bg-site-ink ${w}`} /></div>
              ))}
            </div>
          </div>
        </div>

        {/* Multi-studio */}
        <div className="mt-24 flex flex-col items-center gap-14 lg:flex-row">
          <div data-reveal className="min-w-0 flex-1">
            <Eyebrow>Grow from 1 studio to 100</Eyebrow>
            <h3 className="mt-3 font-display text-[28px] leading-[1.1] tracking-[-0.025em] sm:text-[40px]">One login for every location you own</h3>
            <p className="mt-4 text-[18px] leading-[1.55] text-[var(--text-secondary)]">Each studio keeps its own brand, leads, messages and billing. You compare all locations in a single owner view. Adding a new studio takes minutes.</p>
          </div>
          <div data-reveal className={`${CARD} w-full min-w-0 flex-1 p-5`}>
            <div className="mb-3.5 text-[14px] font-semibold">All your studios</div>
            <div className="flex flex-col gap-2.5">
              {([['Downtown Studio', 'bg-blue-600', 'w-[120px]'], ['Riverside Studio', 'bg-emerald-600', 'w-[90px]'], ['Harbour Studio', 'bg-site-accent', 'w-[60px]']] as const).map(([n, c, w]) => (
                <div key={n} className="flex flex-wrap items-center gap-3 rounded-[14px] bg-[var(--bg-page)] p-3.5"><span className={`h-3.5 w-3.5 rounded-full ${c}`} /><span className="min-w-[120px] flex-1 text-[14px]">{n}</span><div className={`h-2 rounded ${c} ${w}`} /></div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 8 · Results */}
      <section className="bg-site-accent px-4 py-14 text-center text-white sm:px-8 sm:py-20">
        <div data-reveal className="mx-auto max-w-[1200px]">
          <div className="text-[12px] font-semibold uppercase tracking-[0.12em]">What studios can expect</div>
          <div className="mt-8 flex flex-wrap items-start justify-center gap-8">
            {[['<30s', 'to a first reply, day or night'], ['60%', 'fewer leads lost to waiting'], ['3x', 'more trial bookings than slow, manual replies']].map(([v, l]) => (
              <div key={v} className="min-w-[220px] flex-1"><div className="font-display text-[44px] leading-[1.1] sm:text-[56px] lg:text-[64px]">{v}</div><div className="mt-2 text-[16px]">{l}</div></div>
            ))}
          </div>
        </div>
      </section>

      {/* 9 · Trust */}
      <section id="trust" className={`${WRAP} scroll-mt-28 ${SECTION_Y}`}>
        <div data-reveal className="max-w-[720px]">
          <Eyebrow>Security and trust</Eyebrow>
          <H2>It is your members’ data. <em className="italic text-site-accent">We treat it that way.</em></H2>
        </div>
        <div data-stagger className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {TRUST.map(([Icon, title, text]) => (
            <div key={title} className={`${CARD} p-6`}>
              <Icon className="h-7 w-7 text-site-accent" strokeWidth={1.8} />
              <div className="mt-4 text-[18px] font-medium">{title}</div>
              <p className="mt-2 text-[15px] leading-[1.5] text-[var(--text-secondary)]">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 10 · How are we different */}
      <section className={`border-y border-[var(--border-default)] bg-white ${SECTION_Y}`}>
        <div className={WRAP}>
          <div data-reveal className="max-w-[760px]">
            <Eyebrow>How are we different?</Eyebrow>
            <H2>More than studio management. <em className="italic text-site-accent">A connected growth platform.</em></H2>
            <p className="mt-4 text-[18px] leading-[1.55] text-[var(--text-secondary)]">It works alongside the studio software you already use. It connects every conversation and growth activity across the whole member journey.</p>
          </div>
          <ol data-stagger className="mt-12 flex flex-wrap items-start gap-4">
            {JOURNEY.map(([t, d], i) => (
              <li key={t} className="min-w-[160px] flex-1">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-site-accent font-semibold text-white">{i + 1}</span>
                <div className="mt-3.5 text-[17px] font-medium">{t}</div>
                <p className="mt-1.5 text-[14px] leading-[1.5] text-[var(--text-secondary)]">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <ClosingCta
        title={<>From chaos to command. <em className="italic">Let’s build together.</em></>}
        text="Stop juggling tools. Start growing your fitness studio."
        primary={{ href: '/pricing', label: 'Start your trial' }}
      />
      <SiteFooter />
    </div>
  );
}

