"use client";

// Landing page — "Live-first": the animated lead feed is the hero, full-bleed and
// front-and-center, dense and product-forward rather than illustrated.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BarChart3, CalendarCheck, CreditCard, GitBranch, Inbox, MessagesSquare, Sparkles, Workflow } from 'lucide-react';
import { CountUp } from '@/components/site/CountUp';
import { Avatar } from '@/components/site/Avatar';
import { ChannelIcon } from '@/components/site/ChannelIcon';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ClosingCta } from '@/components/site/ClosingCta';
import { Reveal } from '@/components/site/Reveal';
import { siteFontClass } from '@/components/site/fonts';
import { PRODUCT } from '@/config/InfAIraSocial';

type Channel = 'Instagram' | 'Facebook' | 'TikTok' | 'WhatsApp';
type Status = 'New' | 'AI replying' | 'Booked' | 'Won';
interface Lead { id: string; name: string; channel: Channel; time: string; status: Status; message: string }

const NAMES = ['Maya Chen', 'Daniel Okafor', 'Priya Nair', 'Lucas Silva', 'Amara Diallo', 'Thomas Reed', 'Nur Aisyah', 'Emma Carter'];
const CHANNELS: Channel[] = ['Instagram', 'Facebook', 'TikTok', 'WhatsApp'];
const MESSAGES = [
  'Do you have a table for four tonight?', 'Is the linen dress still available in M?',
  'Can I book a cleaning next Tuesday?', 'What time do you open on Sundays?',
  'Can I get a quote for a group of 20?', 'Do you offer a free trial class?',
];
const INITIAL: Lead[] = [
  { id: '1', name: 'Maya Chen', channel: 'Instagram', time: 'Just now', status: 'AI replying', message: 'Do you have a table for four tonight?' },
  { id: '2', name: 'Daniel Okafor', channel: 'WhatsApp', time: '2m ago', status: 'Booked', message: 'Can I book a cleaning next Tuesday?' },
  { id: '3', name: 'Priya Nair', channel: 'Facebook', time: '5m ago', status: 'Won', message: 'Is the linen dress still available in M?' },
  { id: '4', name: 'Lucas Silva', channel: 'TikTok', time: '8m ago', status: 'New', message: 'Can I get a quote for a group of 20?' },
  { id: '5', name: 'Amara Diallo', channel: 'Instagram', time: '11m ago', status: 'Booked', message: 'What time do you open on Sundays?' },
  { id: '6', name: 'Thomas Reed', channel: 'WhatsApp', time: '14m ago', status: 'Won', message: 'Do you offer a free trial class?' },
];
const ST: Record<Status, string> = {
  New: 'bg-zinc-100 text-zinc-600', 'AI replying': 'bg-amber-100 text-amber-900',
  Booked: 'bg-sky-100 text-sky-900', Won: 'bg-emerald-100 text-emerald-900',
};

const FEATURES: [React.ElementType, string, string][] = [
  [MessagesSquare, 'Unified inbox', 'Every channel, one thread list.'],
  [Sparkles, 'AI agents', 'Replies in seconds, in your voice.'],
  [Workflow, 'Pipelines', 'Every lead, tracked to close.'],
  [CalendarCheck, 'Campaigns', 'Reach a segment in one go.'],
  [CreditCard, 'Payments', 'Invoices and plans, built in.'],
  [BarChart3, 'Analytics', 'What is working, in one view.'],
];

export default function LandingPreviewA() {
  const [leads, setLeads] = useState<Lead[]>(INITIAL);
  useEffect(() => {
    const t = setInterval(() => {
      setLeads((prev) => {
        const next: Lead = {
          id: Math.random().toString(36).slice(2),
          name: NAMES[Math.floor(Math.random() * NAMES.length)]!,
          channel: CHANNELS[Math.floor(Math.random() * CHANNELS.length)]!,
          status: 'AI replying',
          message: MESSAGES[Math.floor(Math.random() * MESSAGES.length)]!,
          time: 'Just now',
        };
        const aged = prev.map((l, i) => ({ ...l, time: ['1m ago', '3m ago', '6m ago', '9m ago', '12m ago'][i] ?? '15m ago' }));
        return [next, ...aged].slice(0, 6);
      });
    }, 3800);
    return () => clearInterval(t);
  }, []);

  const feedRef = useRef<HTMLDivElement>(null);
  const rects = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const root = feedRef.current;
    if (!root) return;
    const box = root.getBoundingClientRect();
    const els = [...root.querySelectorAll<HTMLElement>('[data-id]')];
    const now = new Map(els.map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.id!, { x: r.left - box.left, y: r.top - box.top }]; }));
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const el of els) {
        const prev = rects.current.get(el.dataset.id!);
        const cur = now.get(el.dataset.id!)!;
        if (!prev || (prev.x === cur.x && prev.y === cur.y)) continue;
        el.style.transition = 'none';
        el.style.translate = `${prev.x - cur.x}px ${prev.y - cur.y}px`;
        requestAnimationFrame(() => { el.style.transition = 'translate .5s cubic-bezier(.2,.9,.1,1)'; el.style.translate = '0 0'; });
      }
    }
    rects.current = now;
  }, [leads]);

  return (
    <div className={`${siteFontClass} min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]`}>
      <Reveal />
      <SiteHeader />

      <section className="px-4 pt-28 sm:px-8 sm:pt-36">
        <div data-reveal className="mx-auto max-w-[1180px] text-center">
          <h1 className="font-display text-[40px] leading-[1.05] tracking-[-0.03em] sm:text-[64px]">
            Watch every conversation get <em className="italic">answered</em> — live
          </h1>
          <p className="mx-auto mt-4 max-w-[52ch] text-[16px] text-[var(--text-secondary)] sm:text-[18px]">
            {PRODUCT.name} replies to leads across Instagram, Facebook, WhatsApp and TikTok the moment they come in. This is a real feed, updating as you read.
          </p>
          <Link href="/pricing" className="mt-7 inline-flex h-12 items-center gap-2 rounded-full bg-[var(--text-primary)] px-7 text-[15px] font-medium text-white transition-transform hover:-translate-y-0.5">
            Get started <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Full-bleed live feed */}
        <div id="live" data-reveal className="mx-auto mt-10 max-w-[1180px] scroll-mt-28 overflow-hidden rounded-[20px] border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
          <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
            <div className="flex items-center gap-2 text-[13px] font-medium"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Live conversations</div>
            <div className="text-[12px] text-[var(--text-secondary)]">24 open · 4 channels</div>
          </div>
          <div ref={feedRef} data-stagger className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {leads.map((l, i) => (
              <div key={l.id} data-id={l.id} className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-page)] p-3 transition-colors hover:border-[var(--text-secondary)]/30">
                <div className="flex items-center gap-2">
                  <span className="relative"><Avatar name={l.name} size={28} /><ChannelIcon channel={l.channel} size={12} className="absolute -bottom-0.5 -right-0.5 rounded-[3px] bg-white ring-1 ring-white" /></span>
                  <div className="min-w-0 flex-1"><div className="truncate text-[12.5px] font-semibold">{l.name}</div><div className="text-[10.5px] text-[var(--text-secondary)]">{l.time}</div></div>
                  {i !== 0 && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${ST[l.status]}`}>{l.status}</span>}
                </div>
                <p className="mt-2 line-clamp-2 rounded-lg bg-white px-2.5 py-2 text-[11.5px] leading-snug">{l.message}</p>
                {i === 0 && (
                  <p className="mt-1.5 line-clamp-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-[11px] leading-snug text-emerald-900 ring-1 ring-emerald-900/10">
                    <span className="mb-0.5 flex items-center gap-1 text-[10px] font-medium"><Sparkles className="h-3 w-3" />AI agent · 3s</span>
                    Yes! We can help — want me to hold that for you?
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Compact capability strip — rows, not illustrated panels */}
      <section id="product" data-reveal className="mx-auto mt-24 max-w-[1180px] scroll-mt-28 px-4 sm:px-8">
        <div data-stagger className="grid grid-cols-1 gap-px overflow-hidden rounded-[20px] border border-[var(--border-default)] bg-[var(--border-default)] sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([Icon, title, text]) => (
            <div key={title} className="flex gap-3 bg-[var(--bg-card)] p-5 transition-colors hover:bg-[var(--bg-page)]">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--bg-page)]"><Icon className="h-4.5 w-4.5" strokeWidth={1.8} /></span>
              <div><div className="text-[14.5px] font-medium">{title}</div><p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{text}</p></div>
            </div>
          ))}
        </div>
      </section>

      {/* Who it's for */}
      <section id="industries" data-reveal className="mx-auto mt-24 max-w-[1180px] scroll-mt-28 px-4 sm:px-8">
        <div className="text-center">
          <h2 className="font-display text-[28px] tracking-[-0.02em] sm:text-[34px]">Any business with more than one place to watch</h2>
        </div>
        <div data-stagger className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            ['Multi-location fitness & wellness', 'Studios, gyms and clinics running leads and messages across several branches.'],
            ['Hospitality & retail groups', 'Restaurants, salons and shops juggling bookings and DMs on every channel at once.'],
            ['Service businesses that book', 'Cleaners, trainers and clinics where a fast reply is the difference between a lead and a no-show.'],
          ].map(([title, text]) => (
            <div key={title} className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 transition-colors hover:border-[var(--text-secondary)]/30">
              <div className="text-[14.5px] font-medium">{title}</div>
              <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section data-reveal className="mx-auto mt-24 max-w-[1180px] px-4 sm:px-8">
        <div data-stagger className="grid grid-cols-2 gap-6 text-center sm:grid-cols-4">
          {[[Inbox, '1,284', 'Replies today'], [BarChart3, '38s', 'Median reply'], [GitBranch, '312', 'Bookings'], [CreditCard, '$8.4k', 'Revenue']].map(([Icon, v, l]) => {
            const I = Icon as React.ElementType;
            return (
              <div key={l as string}>
                <I className="mx-auto h-5 w-5 text-[var(--text-secondary)]" strokeWidth={1.6} />
                <div className="mt-2 font-display text-[28px] tracking-[-0.02em]"><CountUp value={v as string} /></div>
                <div className="mt-1 text-[12.5px] text-[var(--text-secondary)]">{l as string}</div>
              </div>
            );
          })}
        </div>
      </section>

      <ClosingCta title={<>Let it reply <em className="italic">while you work</em></>} />
      <SiteFooter />
    </div>
  );
}
