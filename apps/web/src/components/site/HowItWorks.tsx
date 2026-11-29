'use client';

import Link from 'next/link';
import {
  Activity, ArrowRight, BarChart3, BookOpen, CalendarDays, Check, Crosshair, CreditCard,
  Headphones, Inbox, MessageCircle, SlidersHorizontal, Sparkles, User, Users, Zap,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { ChannelIcon, type ChannelName } from './ChannelIcon';
import { StackedPages, type StackPage } from './StackedPages';
import { PRODUCT } from '@/config/InfAIraSocial';

// Home "How it works": four steps told as a stack of pages (see StackedPages). Each card has a
// text column left (step pill, serif headline, body, a row of small tiles),
// and one product panel right.

/* ── shared bits ── */

function Step({ n, title, text, aside, children }: { n: number; title: string; text: string; aside: React.ReactNode; children: React.ReactNode }) {
  return (
    // minmax(0,1fr) on mobile too: a plain `grid` column grows to its widest unbreakable row and overflows the screen
    <div className="grid w-full grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.15fr)] md:items-center md:gap-10">
      <div>
        <span className="inline-block rounded-full bg-site-lavender/50 px-3.5 py-1 text-[12.5px] font-semibold uppercase tracking-[0.06em] text-site-ink2/80">Step {n} of 4</span>
        <h3 className="mt-5"><span className="block font-display text-[34px] leading-[1.05] tracking-[-0.02em] text-site-ink2 lg:text-[44px]">{title}</span></h3>
        <p className="mt-4 max-w-[38ch] text-[16px] leading-[1.55] tracking-[-0.01em] text-site-ink2/65 lg:text-[17px]">{text}</p>
        <div className="mt-7">{aside}</div>
      </div>
      {children}
    </div>
  );
}

const Panel = ({ className = '', children }: { className?: string; children: React.ReactNode }) => (
  <div className={`rounded-[22px] border border-slate-100 bg-white p-4 sm:p-5 ${className}`}>{children}</div>
);

const PanelTitle = ({ icon: Icon, children, right }: { icon?: React.ElementType; children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="flex items-center gap-2.5">
    {Icon && <Icon className="h-5 w-5 shrink-0 text-site-ink2/70" strokeWidth={1.7} />}
    <span className="text-[17px] font-semibold tracking-[-0.02em]">{children}</span>
    {right && <span className="ml-auto">{right}</span>}
  </div>
);

const Pill = ({ tint = 'bg-site-mint text-emerald-900', icon: Icon = Check, children }: { tint?: string; icon?: React.ElementType; children: React.ReactNode }) => (
  <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium ${tint}`}>
    <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />{children}
  </span>
);

// Row of small neutral tiles under the text column (ink icon or a channel logo on paper, like the site's other tiles)
const Tiles = ({ children }: { children: React.ReactNode }) => <div className="flex gap-3">{children}</div>;
const Tile = ({ children }: { children: React.ReactNode }) => (
  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-site-paper ring-1 ring-site-ink2/[.06]">{children}</span>
);

/* ── step 1: channels ── */

const CHANNELS: [ChannelName, string, string, string][] = [
  ['Instagram', '@yourbusiness', '2m ago', 'bg-site-blush/70'],
  ['Facebook', 'Your Business Page', '5m ago', 'bg-site-sky'],
  ['WhatsApp', PRODUCT.company.phone?.shown ?? '+1 555 0100', 'just now', 'bg-site-mint'], // 555-01xx numbers are never real
  ['TikTok', '@yourbusiness', '12m ago', 'bg-site-butter'],
];

const step1 = (
  <Step n={1} title="Connect your channels" text="Link Instagram, Facebook, WhatsApp and TikTok in a few clicks. Every message, comment and DM lands in one inbox."
    aside={<Tiles>{CHANNELS.map(([c]) => <Tile key={c}><ChannelIcon channel={c} size={22} className="rounded-md" /></Tile>)}</Tiles>}>
    <Panel>
      <PanelTitle right={<Pill>4 of 4 connected</Pill>}>Channels</PanelTitle>
      <div className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
        {CHANNELS.map(([c, handle, ago, tint]) => (
          <div key={c} className="flex items-center gap-3 py-3">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tint}`}><ChannelIcon channel={c} size={20} className="rounded-md" /></span>
            <div className="min-w-0 flex-1"><div className="text-[14.5px] font-semibold">{c}</div><div className="truncate text-[12.5px] text-slate-500">{handle}</div></div>
            <Pill>Connected</Pill>
            <span className="hidden w-[68px] shrink-0 border-l border-slate-100 pl-3 text-[12.5px] text-slate-500 sm:block">{ago}</span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-2 text-[13.5px]"><Inbox className="h-4 w-4 text-site-ink2/60" strokeWidth={1.7} /><b className="font-semibold">Unified inbox</b><span className="text-slate-500">· 37 new messages today</span></div>
      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full" aria-hidden="true">
        <span className="w-[27%] bg-site-blush" /><span className="w-[26%] bg-site-sky" /><span className="w-[25%] bg-site-mint" /><span className="flex-1 bg-site-butter" />
      </div>
    </Panel>
  </Step>
);

/* ── step 2: knowledge ── */

// File-type icons (public/assets/filetypes/*.webp, transparent, 96px)
type FileKind = 'pdf' | 'docs' | 'xlsx';
const FileIcon = ({ kind, size = 20 }: { kind: FileKind; size?: number }) => (
  <img src={`/assets/filetypes/${kind}.webp`} alt="" aria-hidden="true" width={size} height={size} className="shrink-0 select-none object-contain" style={{ width: size, height: size }} />
);

const FILES: [FileKind, string, string, string][] = [
  ['pdf', 'FAQs.pdf', '24 answers', 'bg-site-blush/70'],
  ['pdf', 'Menu.pdf', '3 pages', 'bg-site-blush/70'],
  ['xlsx', 'Price list.xlsx', '38 items', 'bg-site-mint'],
  ['docs', 'Policies.docx', 'refunds, cancellations', 'bg-site-sky'],
];

const step2 = (
  <Step n={2} title="Teach your agent" text="Upload your FAQs, menus, price lists and policies once. Your agent learns how you talk, and you decide what it answers."
    aside={<Tiles>{(['pdf', 'docs', 'xlsx'] as const).map((k) => <Tile key={k}><FileIcon kind={k} size={26} /></Tile>)}</Tiles>}>
    <Panel>
      <PanelTitle icon={BookOpen}>Knowledge</PanelTitle>
      <div className="mt-3 divide-y divide-slate-100">
        {FILES.map(([kind, name, detail, tint]) => (
          <div key={name} className="flex items-center gap-3 py-2">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tint}`}><FileIcon kind={kind} size={18} /></span>
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{name}</span>
            <span className="hidden w-[150px] shrink-0 truncate border-l border-slate-100 pl-3 text-[12.5px] text-slate-500 sm:block">{detail}</span>
            <Pill>Learned</Pill>
          </div>
        ))}
      </div>
      <div className="mt-2 border-t border-slate-100 pt-3">
        <PanelTitle icon={SlidersHorizontal}>Tone of voice</PanelTitle>
        <div className="mt-2.5 grid grid-cols-3 gap-2 text-[13px]">
          <span className="flex items-center justify-center gap-1.5 rounded-xl bg-site-lavender/50 py-2 font-medium"><Check className="h-3.5 w-3.5" strokeWidth={2.2} />Warm</span>
          <span className="rounded-xl py-2 text-center text-slate-600 ring-1 ring-slate-200">Professional</span>
          <span className="rounded-xl py-2 text-center text-slate-600 ring-1 ring-slate-200">Playful</span>
        </div>
      </div>
      <div className="mt-3 border-t border-slate-100 pt-3">
        <PanelTitle icon={MessageCircle}>Test your agent</PanelTitle>
        <div className="mt-2.5 space-y-2 text-[13.5px]">
          <div className="flex items-center gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100"><User className="h-4 w-4 text-slate-500" strokeWidth={1.8} /></span><span className="rounded-2xl bg-slate-100 px-3.5 py-2">Are you open on Sundays?</span></div>
          <div className="flex items-start gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-site-lavender/50"><Sparkles className="h-4 w-4" strokeWidth={1.8} /></span>
            <div><span className="inline-block rounded-2xl bg-site-lavender/45 px-3.5 py-2">Yes! We’re open 10am to 6pm on Sundays.</span>
              <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-slate-500"><FileIcon kind="pdf" size={14} />From FAQs.pdf</div></div>
          </div>
        </div>
      </div>
    </Panel>
  </Step>
);

/* ── step 3: live ── */

const step3 = (
  <Step n={3} title="Switch it on" text="Your agent replies in seconds, day and night. It scores every lead and hands anything tricky to your team."
    aside={<Tiles>{[MessageCircle, BarChart3, Users].map((I, k) => <Tile key={k}><I className="h-5 w-5 text-site-ink2/75" strokeWidth={1.7} /></Tile>)}</Tiles>}>
    <Panel>
      <div className="flex items-center gap-3">
        <span className="relative h-7 w-12 shrink-0 rounded-full bg-emerald-600" aria-hidden="true"><span className="absolute right-1 top-1 h-5 w-5 rounded-full bg-white shadow" /></span>
        <span className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.02em] sm:text-[16.5px]">Concierge agent is live</span>
        <span className="ml-auto rounded-full bg-slate-100 px-3 py-1 text-[12.5px] font-medium text-slate-600">24/7</span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {([[Zap, '4s', 'Median reply', 'bg-site-mint', 'text-emerald-700'], [MessageCircle, '47', 'Conversations today', 'bg-site-sky', 'text-blue-700'], [Headphones, '3', 'Handed to team', 'bg-site-butter', 'text-amber-700']] as const).map(([I, v, label, tint, ink]) => (
          <div key={label} className={`rounded-2xl p-3 sm:p-3.5 ${tint}`}>
            <I className={`h-4 w-4 ${ink}`} strokeWidth={1.8} />
            <div className="mt-2 text-[24px] font-semibold leading-none tracking-[-0.03em]">{v}</div>
            <div className="mt-1.5 text-[11.5px] leading-tight text-site-ink2/70 sm:text-[12.5px]">{label}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 border-t border-slate-100 pt-4">
        <PanelTitle icon={Activity}>Live activity</PanelTitle>
        <div className="mt-2 divide-y divide-slate-100">
          {([['Maya Chen', 'Table for four tonight?', 'Answered by AI', 'bg-site-mint text-emerald-900', Check],
            ['Thomas Reed', 'Is the 2-bedroom still free?', 'Lead scored · Fit 94', 'bg-site-butter text-amber-900', Crosshair],
            ['Emma Carter', 'I’d like a refund', 'Handed to Alex', 'bg-site-blush text-rose-900', Users]] as const).map(([who, q, status, tint, I]) => (
            <div key={who} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
              <Avatar name={who} size={36} />
              <div className="min-w-0 flex-1 basis-[150px]"><div className="text-[14px] font-semibold">{who}</div><div className="truncate text-[12.5px] text-slate-500">{q}</div></div>
              <Pill tint={tint} icon={I}>{status}</Pill>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  </Step>
);

/* ── step 4: booked and paid ── */

const DAYS: [string, number, string[]][] = [
  ['Mon', 23, ['bg-site-green/60']], ['Tue', 24, ['bg-site-lavender', 'bg-site-butter']], ['Wed', 25, []],
  ['Thu', 26, ['bg-site-sky']], ['Fri', 27, ['bg-site-rose/70', 'bg-site-green/60']], ['Sat', 28, ['bg-site-green', 'bg-site-butter']],
  ['Sun', 29, ['bg-site-rose/70']],
];

const step4 = (
  <Step n={4} title="Get booked and paid" text="Bookings land in your calendar, deposits are paid inside the chat with Stripe, and you see what every conversation is worth."
    aside={<Link href="/pricing" className="inline-flex h-12 items-center gap-2 rounded-full bg-site-ink2 px-6 text-[15px] font-medium text-white">Get started <ArrowRight className="h-4 w-4" /></Link>}>
    <div>
      <Panel className="relative z-[1]">
        <PanelTitle icon={CalendarDays}>This week</PanelTitle>
        <div className="mt-3 grid grid-cols-7 gap-1.5 sm:gap-2">
          {DAYS.map(([d, n, bars]) => (
            <div key={d} className={`flex flex-col items-center rounded-xl px-1 pb-2.5 pt-2 ring-1 ${d === 'Sat' ? 'bg-site-mint/70 ring-transparent' : 'ring-slate-100'}`}>
              <span className="text-[11px] text-slate-500">{d}</span>
              <span className="text-[15px] font-semibold">{n}</span>
              <div className="mt-1.5 flex w-full flex-col gap-1">{bars.map((b, k) => <span key={k} className={`h-1.5 rounded-full ${b}`} />)}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl p-3 ring-1 ring-slate-100">
          <Avatar name="Maya Chen" size={40} />
          <div className="min-w-0 flex-1 basis-[150px] border-l border-slate-100 pl-3"><div className="text-[15px] font-semibold">Table for 4</div><div className="text-[12.5px] text-slate-500">Sat 7:30pm · Maya Chen</div></div>
          <Pill>Booked by AI</Pill>
        </div>
      </Panel>
      <Panel className="relative -mt-2 ml-2 shadow-[0_12px_30px_-12px_rgba(0,0,0,.12)] sm:ml-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-site-sky"><CreditCard className="h-5 w-5 text-blue-700" strokeWidth={1.8} /></span>
          <div className="min-w-0 flex-1 basis-[150px] border-l border-slate-100 pl-3"><div className="truncate text-[12.5px] text-slate-500">Deposit · Group booking</div><div className="text-[26px] font-semibold leading-tight tracking-[-0.03em]">$120.00</div></div>
          <Pill tint="bg-site-sky text-blue-900">Paid via Stripe</Pill>
        </div>
        <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-[13.5px]"><BarChart3 className="h-4 w-4 text-site-ink2/60" strokeWidth={1.7} /><b className="font-semibold">$3,480</b><span className="text-slate-500">from 26 bookings this week</span></div>
        <svg viewBox="0 0 300 60" className="mt-2 h-14 w-full" preserveAspectRatio="none" aria-hidden="true">
          <path d="M5 50 L55 38 L105 46 L155 32 L205 27 L255 31 L295 12 L295 60 L5 60Z" fill="#9BD8A9" fillOpacity=".25" />
          <path d="M5 50 L55 38 L105 46 L155 32 L205 27 L255 31 L295 12" fill="none" stroke="#2F9E57" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
      </Panel>
    </div>
  </Step>
);

const PAGES: StackPage[] = [
  { key: 'connect', content: step1 },
  { key: 'teach', content: step2 },
  { key: 'live', content: step3 },
  { key: 'booked', content: step4 },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-28 px-4 pt-[140px] sm:px-6 sm:pt-[180px]">
      <div data-reveal className="mx-auto max-w-[720px] text-center">
        <span className="text-[16px] font-medium uppercase leading-6 tracking-[0.01em] text-site-ink2/75">How it works</span>
        <h2 className="mt-3"><span className="block font-display text-[38px] leading-[1] tracking-[-0.02em] text-site-ink2 sm:text-[54px] sm:leading-[1.1]">Four steps to every customer <em className="italic">answered</em></span></h2>
        <p className="mx-auto mt-4 max-w-[560px] text-[17px] leading-[1.4] tracking-[-0.01em] text-site-ink2/65 sm:text-[18px]">Connect your channels, teach your agent, switch it on and watch the bookings come in.</p>
      </div>
      <div className="mt-12 lg:mt-[60px]"><StackedPages pages={PAGES} /></div>
    </section>
  );
}
