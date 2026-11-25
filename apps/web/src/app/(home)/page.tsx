"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  MessageSquare,
  Users,
  Globe,
  CheckCircle,
  Activity,
  Menu,
  X as XIcon,
  Phone,
  Mail,
  MapPin,
  UserPlus,
  Sparkles,
  GitBranch,
  CalendarCheck,
  Clock,
  Database,
} from 'lucide-react';

interface SimulatedLead {
  id: string;
  name: string;
  source: 'Facebook' | 'Instagram' | 'TikTok' | 'WhatsApp';
  time: string;
  status: 'New Lead' | 'AI Responding' | 'Trial Booked' | 'Member Sold';
  message: string;
}

const INITIAL_SIMULATED_LEADS: SimulatedLead[] = [
  {
    id: '1',
    name: 'Jia Min',
    source: 'Instagram',
    time: 'Just now',
    status: 'Member Sold',
    message: 'I want to sign up for the Gold membership plan!'
  },
  {
    id: '2',
    name: 'Marcus Tan',
    source: 'Facebook',
    time: '2m ago',
    status: 'Trial Booked',
    message: 'Booked a trial class for tomorrow at 6 PM.'
  },
  {
    id: '3',
    name: 'Nurul Huda',
    source: 'WhatsApp',
    time: '5m ago',
    status: 'AI Responding',
    message: 'Is there a parking space near your fitness studio?'
  }
];

const LEAD_NAMES = ['Marcus Tan', 'Siti Aminah', 'Shermin Lim', 'Arjun Prasad', 'Jia Min', 'Ryan Teo', 'Nurul Huda', 'Farhan Rahim', 'Wei Jie', 'Priya Devi'];
const LEAD_SOURCES = ['Facebook', 'Instagram', 'TikTok', 'WhatsApp'] as const;
const LEAD_MESSAGES = [
  'How much is the 10-class trial pass?',
  'Can I bring a friend to my first class?',
  'Do you have beginner classes for yoga?',
  'What are your operating hours on weekends?',
  'I would like to book a private tour of the gym.',
  'Do you provide lockboxes and towels?'
];
const LEAD_STATUSES = ['New Lead', 'AI Responding', 'Trial Booked', 'Member Sold'] as const;

const PLATFORM_TABS = [
  { label: 'Centralize Leads' },
  { label: 'Automate AI Replies' },
  { label: 'Track Conversions' },
] as const;

function FlowConnector({ delay }: { delay: string }) {
  return (
    <div className="relative w-[2px] h-7 bg-emerald-200 ml-6">
      <span className="absolute -top-px left-1/2 -translate-x-1/2 h-2 w-2 rounded-full bg-emerald-500" />
      <span className="absolute -bottom-px left-1/2 -translate-x-1/2 h-2 w-2 rounded-full border-2 border-emerald-400 bg-white" />
      <span className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 h-1.5 w-1.5 rounded-full bg-emerald-500 animate-flow-dot-y" style={{ animationDelay: delay }} />
    </div>
  );
}

export default function Home() {
  // Live Lead Simulator State
  const [simulatedLeads, setSimulatedLeads] = useState<SimulatedLead[]>(INITIAL_SIMULATED_LEADS);

  // Mobile nav state
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Platform tabs section state
  const [activePlatformTab, setActivePlatformTab] = useState(0);

  // Live Lead Stream Simulator Interval
  useEffect(() => {
    const interval = setInterval(() => {
      setSimulatedLeads(prev => {
        let newLead: SimulatedLead;
        let attempts = 0;
        do {
          const randomName = LEAD_NAMES[Math.floor(Math.random() * LEAD_NAMES.length)] || 'Anonymous';
          const randomSource = LEAD_SOURCES[Math.floor(Math.random() * LEAD_SOURCES.length)] || 'WhatsApp';
          const randomStatus = LEAD_STATUSES[Math.floor(Math.random() * LEAD_STATUSES.length)] || 'New Lead';
          const randomMessage = LEAD_MESSAGES[Math.floor(Math.random() * LEAD_MESSAGES.length)] || 'Hello!';
          newLead = {
            id: Math.random().toString(),
            name: randomName,
            source: randomSource,
            time: 'Just now',
            status: randomStatus,
            message: randomMessage
          };
          attempts++;
          // Avoid generating a lead that looks identical to the one right above it.
        } while (prev[0] && newLead.name === prev[0].name && newLead.message === prev[0].message && attempts < 10);

        const updated = [newLead, ...prev.map(l => {
          if (l.time === 'Just now') return { ...l, time: '1m ago' };
          if (l.time === '1m ago') return { ...l, time: '3m ago' };
          return { ...l, time: '5m ago' };
        })];
        return updated.slice(0, 4); // Keep last 4 leads
      });
    }, 4500);

    return () => clearInterval(interval);
  }, []);

  const sourceAccent: Record<SimulatedLead['source'], { tile: string; chip: string }> = {
    Instagram: { tile: 'bg-fuchsia-600', chip: 'bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200' },
    Facebook: { tile: 'bg-blue-600', chip: 'bg-blue-50 text-blue-700 border border-blue-200' },
    TikTok: { tile: 'bg-slate-900', chip: 'bg-slate-100 text-slate-800 border border-slate-200' },
    WhatsApp: { tile: 'bg-emerald-600', chip: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  };

  const statusChip: Record<SimulatedLead['status'], string> = {
    'New Lead': 'bg-blue-50 text-blue-700 border border-blue-200',
    'AI Responding': 'bg-amber-50 text-amber-700 border border-amber-200',
    'Trial Booked': 'bg-purple-50 text-purple-700 border border-purple-200',
    'Member Sold': 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  };

  return (
    <div className="min-h-screen bg-white font-sans text-slate-800 selection:bg-slate-900/10 selection:text-slate-900 overflow-x-hidden">

      {/* ── Navigation (Full Width) ─────────────────── */}
      <header className="sticky top-0 z-50 w-full bg-white">
        <div className="mx-auto flex w-full max-w-[1440px] 2xl:max-w-[1800px] items-center justify-between px-4 md:px-8 py-3">
          <div className="flex items-center gap-2.5 md:gap-3">
            <img src="/logo.png" alt="1herosocial Logo" className="h-10 w-10 md:h-11 md:w-11 object-contain rounded-md" />
            <span className="text-base md:text-lg font-semibold tracking-tight text-slate-900">1herosocial</span>
          </div>

          <nav className="hidden lg:flex items-center gap-7">
            <a href="#simulator" className="text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors">Lead Stream</a>
            <a href="#features" className="text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors">Platform Features</a>
            <Link href="/pricing" className="text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors">Pricing Plans</Link>
            <Link href="/about" className="text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors">About Us</Link>
          </nav>

          <div className="flex items-center gap-2.5 md:gap-4">
            <Link href="/login" className="hidden sm:block text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors">
              Log in
            </Link>
            <Link href="/pricing" className="hidden lg:inline-block">
              <button className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 rounded-md text-[13px] font-semibold transition-colors">
                Get Started <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </Link>
            {/* Hamburger — visible below lg */}
            <button
              onClick={() => setMobileNavOpen(o => !o)}
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden p-2 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              {mobileNavOpen ? <XIcon className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile nav drawer */}
        {mobileNavOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-0.5">
            <a href="#simulator" onClick={() => setMobileNavOpen(false)} className="flex items-center gap-2 px-3 py-2.5 rounded-md text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors">Lead Stream</a>
            <a href="#features" onClick={() => setMobileNavOpen(false)} className="flex items-center gap-2 px-3 py-2.5 rounded-md text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors">Platform Features</a>
            <Link href="/pricing" onClick={() => setMobileNavOpen(false)} className="flex items-center gap-2 px-3 py-2.5 rounded-md text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors">Pricing Plans</Link>
            <Link href="/about" onClick={() => setMobileNavOpen(false)} className="flex items-center gap-2 px-3 py-2.5 rounded-md text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors">About Us</Link>
            <div className="pt-2 mt-1 border-t border-slate-200 flex flex-col gap-2">
              <Link href="/login" onClick={() => setMobileNavOpen(false)} className="px-3 py-2.5 rounded-md text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors text-center">Log in</Link>
              <Link href="/pricing" onClick={() => setMobileNavOpen(false)}>
                <button className="w-full flex items-center justify-center gap-1.5 bg-slate-900 text-white px-3.5 py-2.5 rounded-md text-[13px] font-semibold transition-colors">
                  Get Started <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* ── Hero (Centered) ──────────────────────────── */}
      <section className="pt-16 pb-20 md:pt-24 md:pb-28 px-4 md:px-8 max-w-[1440px] 2xl:max-w-[1800px] mx-auto">
        <div className="max-w-3xl mx-auto text-center space-y-6">
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-slate-900 leading-[1.08]">
            Welcome to effortless studio growth.
          </h1>

          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed">
            1herosocial is the platform that centralizes leads, automates cross-channel replies, and grows every studio location around the clock.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
            <Link href="/pricing">
              <button className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-6 py-3 rounded-md text-[15px] font-semibold transition-colors">
                View Pricing Plans <ArrowRight className="h-4 w-4" />
              </button>
            </Link>
          </div>

          {/* Benefit Checkmarks */}
          <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-2.5 pt-2 text-[13px] text-slate-600 font-medium">
            <div className="flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4 text-slate-900" />
              Setup in under 5 minutes
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4 text-slate-900" />
              Enterprise security &amp; support
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4 text-slate-900" />
              Multi-location ready
            </div>
          </div>
        </div>
      </section>

      {/* ── Platform Tabs (Intelligent System) ─────── */}
      <section className="bg-white py-14 md:py-20 px-4 md:px-8">
        <div className="max-w-[1440px] 2xl:max-w-[1800px] mx-auto">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-semibold text-slate-900 tracking-tight leading-tight">
              The AI system that never sleeps.
            </h2>
            <p className="text-slate-600 text-[15px] sm:text-base mt-3 leading-relaxed">
              Picks up leads at 2am. Books trial classes before they go cold. Hands your front desk the answer before a member has to ask.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left: vertical tab list */}
            <div className="lg:col-span-4 lg:sticky lg:top-24">
              <div className="flex lg:flex-col overflow-x-auto lg:overflow-visible gap-1 -mx-1 px-1 lg:mx-0 lg:px-0">
                {PLATFORM_TABS.map((tab, idx) => (
                  <button
                    key={tab.label}
                    onClick={() => setActivePlatformTab(idx)}
                    className={`shrink-0 text-left py-3 pl-4 pr-4 border-l-2 text-[14px] transition-colors ${
                      activePlatformTab === idx
                        ? 'border-slate-900 text-slate-900 font-semibold'
                        : 'border-slate-200 text-slate-400 hover:text-slate-600 font-medium'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Right: panel content per tab */}
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm p-5 sm:p-6 md:p-8 min-h-[360px]">
              {activePlatformTab === 0 && (
                <div>
                  <h3 className="font-semibold text-slate-900 text-[15px] mb-4">Leads Ready to Book</h3>
                  <div className="space-y-2.5">
                    {[
                      { name: 'Priya Devi', source: 'Instagram' as const, score: 94, note: 'Asked about trial pricing' },
                      { name: 'Wei Jie', source: 'WhatsApp' as const, score: 89, note: 'Wants a tour this week' },
                      { name: 'Farhan Rahim', source: 'Facebook' as const, score: 81, note: 'Asked about class schedule' },
                    ].map((lead) => (
                      <div key={lead.name} className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`h-8 w-8 rounded-md flex items-center justify-center font-semibold text-white text-[12px] shrink-0 ${sourceAccent[lead.source].tile}`}>
                            {lead.source[0]}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-slate-900">{lead.name}</div>
                            <div className="text-[12px] text-slate-500 truncate">{lead.note}</div>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-1 rounded-md shrink-0">Fit {lead.score}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activePlatformTab === 1 && (
                <div>
                  <h3 className="font-semibold text-slate-900 text-[15px] mb-4">AI Draft Reply</h3>
                  <div className="border border-slate-200 rounded-lg p-4">
                    <div className="text-[11px] text-slate-400 mb-1">To</div>
                    <div className="text-[13px] font-semibold text-slate-900 mb-3">Priya Devi</div>
                    <div className="text-[11px] text-slate-400 mb-1">Draft</div>
                    <p className="text-[13px] text-slate-700 leading-relaxed">
                      Hi Priya, thanks for reaching out! Our 10-class trial pass is $49 and works at any of our locations. Want me to book you in for a free intro class this week?
                    </p>
                    <div className="flex items-center gap-2 mt-4">
                      <button className="bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-semibold px-3.5 py-2 rounded-md transition-colors">Send reply</button>
                      <button className="text-slate-500 hover:text-slate-700 text-[12px] font-medium px-3.5 py-2 rounded-md transition-colors">Edit draft</button>
                    </div>
                  </div>
                </div>
              )}

              {activePlatformTab === 2 && (
                <div>
                  <h3 className="font-semibold text-slate-900 text-[15px] mb-6">How a lead becomes a member</h3>

                  <div className="border border-slate-200 rounded-lg p-3 w-fit max-w-full">
                    <span className="text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.5 rounded">Trigger</span>
                    <div className="flex items-center gap-2 mt-2">
                      <UserPlus className="h-4 w-4 text-slate-500 shrink-0" />
                      <span className="text-[12.5px] font-semibold text-slate-900">New Lead Captured</span>
                    </div>
                  </div>
                  <FlowConnector delay="0s" />

                  <div className="border border-slate-200 rounded-lg p-3 w-fit max-w-full">
                    <span className="text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded">Completed</span>
                    <div className="flex items-center gap-2 mt-2">
                      <Sparkles className="h-4 w-4 text-slate-500 shrink-0" />
                      <span className="text-[12.5px] font-semibold text-slate-900">AI Scores Lead</span>
                    </div>
                  </div>
                  <FlowConnector delay="0.6s" />

                  <div className="border border-slate-200 rounded-lg p-3 w-fit max-w-full">
                    <span className="text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded">Completed</span>
                    <div className="flex items-center gap-2 mt-2">
                      <GitBranch className="h-4 w-4 text-slate-500 shrink-0" />
                      <span className="text-[12.5px] font-semibold text-slate-900">Hot Lead?</span>
                    </div>
                  </div>
                  <FlowConnector delay="1.2s" />

                  <div className="flex flex-wrap items-start gap-6">
                    <div>
                      <div className="text-[11px] font-semibold text-emerald-700 mb-1.5 pl-1">True</div>
                      <div className="border border-slate-200 rounded-lg p-3 w-fit max-w-full">
                        <span className="text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded">Trial Booked</span>
                        <div className="flex items-center gap-2 mt-2">
                          <CalendarCheck className="h-4 w-4 text-slate-500 shrink-0" />
                          <span className="text-[12.5px] font-semibold text-slate-900">Book Trial Class</span>
                        </div>
                      </div>
                      <FlowConnector delay="1.8s" />
                      <div className="border border-slate-200 rounded-lg p-3 w-fit max-w-full">
                        <span className="text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded">Completed</span>
                        <div className="flex items-center gap-2 mt-2">
                          <Database className="h-4 w-4 text-slate-500 shrink-0" />
                          <span className="text-[12.5px] font-semibold text-slate-900">Synced to CRM</span>
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-slate-400 mb-1.5 pl-1">False</div>
                      <div className="border border-slate-200 rounded-lg p-3 w-fit max-w-full">
                        <span className="text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded">Queued</span>
                        <div className="flex items-center gap-2 mt-2">
                          <Clock className="h-4 w-4 text-slate-500 shrink-0" />
                          <span className="text-[12.5px] font-semibold text-slate-900">Add to Nurture Sequence</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Live Lead Stream Simulator (Single Unified Panel) ── */}
      <section id="simulator" className="bg-white py-14 md:py-20 px-4 md:px-8">
        <div className="max-w-[1440px] 2xl:max-w-[1800px] mx-auto">
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 md:p-8 shadow-sm relative">
            <div className="absolute top-5 right-5 sm:top-6 sm:right-6 flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] px-2.5 py-1 rounded-md font-semibold">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
              </span>
              Live Feed Simulating
            </div>

            <div className="flex items-center gap-2 mb-2">
              <Activity className="h-5 w-5 text-slate-900" />
              <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">Real-Time Lead &amp; AI Activity</h2>
            </div>
            <p className="text-slate-600 text-[15px] leading-relaxed max-w-2xl">
              Watch how incoming queries across Instagram, Facebook, and WhatsApp are instantly handled by our AI pipeline. FAQs are scanned dynamically to draft replies and trigger conversions instantly.
            </p>

            <div className="flex flex-wrap gap-x-7 gap-y-3 mt-5 pt-5 pb-1 border-t border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-center text-emerald-700 font-semibold text-[11px] shrink-0">99%</div>
                <span className="text-[13px] text-slate-600 font-medium">Response speed under 5 seconds</span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 bg-blue-50 border border-blue-200 rounded-md flex items-center justify-center text-blue-700 font-semibold text-[11px] shrink-0">3.4x</div>
                <span className="text-[13px] text-slate-600 font-medium">Increase in booking rate vs manual typing</span>
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-slate-200">
              <div className="flex items-center gap-2 mb-4">
                <h3 className="font-semibold text-slate-900 text-[15px]">Central Lead Stream</h3>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {simulatedLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-200 hover:border-slate-300 hover:bg-slate-50"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`h-9 w-9 rounded-md flex items-center justify-center font-semibold text-white text-[13px] shrink-0 ${sourceAccent[lead.source].tile}`}>
                        {lead.source[0]}
                      </div>
                      <div className="text-left min-w-0">
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="font-semibold text-slate-900 text-[13px]">{lead.name}</span>
                          <span className="text-[11px] text-slate-400">{lead.time}</span>
                          <span className={`text-[10px] uppercase font-semibold tracking-wide px-1.5 py-0.5 rounded ${sourceAccent[lead.source].chip}`}>{lead.source}</span>
                        </div>
                        <p className="text-[13px] text-slate-600 mt-1">&ldquo;{lead.message}&rdquo;</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                      <span className={`text-[11px] font-semibold px-2 py-1 rounded-md ${statusChip[lead.status]}`}>
                        {lead.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Platform Features (Bento Grid Layout) ──── */}
      <section id="features" className="bg-white py-14 md:py-20 px-4 md:px-8">
        <div className="max-w-[1440px] 2xl:max-w-[1800px] mx-auto space-y-10">
          <div className="text-left space-y-3 max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
              One Workspace. Unlimited Growth.
            </h2>
            <p className="text-slate-600 text-[15px]">
              Eliminate software bloat. Control your multi-location fitness studio workflow through unified communications, analytics, and billing modules.
            </p>
          </div>

          {/* Bento Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">

            {/* Box 1 (Span 2 columns) */}
            <div className="md:col-span-2 p-5 sm:p-6 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors duration-200 flex flex-col justify-between">
              <div>
                <div className="h-10 w-10 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center mb-5">
                  <Building2 className="h-5 w-5" />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-2">Multi-Studio Isolated Command Architecture</h3>
                <p className="text-slate-600 leading-relaxed text-[13px] max-w-xl">
                  Manage independent databases, customized pricing charts, messaging channels, and client pipelines for multiple physical locations under a single overarching owner account. Keep operations separated cleanly.
                </p>
              </div>
              <div className="mt-6 flex gap-2">
                <span className="text-[11px] bg-slate-100 text-slate-600 font-medium px-2 py-1 rounded-md">Location Mapping</span>
                <span className="text-[11px] bg-slate-100 text-slate-600 font-medium px-2 py-1 rounded-md">Isolated CRM</span>
              </div>
            </div>

            {/* Box 2 (Span 1 column) */}
            <div className="p-5 sm:p-6 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors duration-200 flex flex-col justify-between">
              <div>
                <div className="h-10 w-10 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center mb-5">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-2">Intelligent RAG Answers</h3>
                <p className="text-slate-600 leading-relaxed text-[13px]">
                  Upload PDF or text FAQs. The AI searches matches with vector search capabilities to draft accurate studio answers.
                </p>
              </div>
              <div className="mt-6 flex gap-2">
                <span className="text-[11px] bg-slate-100 text-slate-600 font-medium px-2 py-1 rounded-md">Vector Embeddings</span>
              </div>
            </div>

            {/* Box 3 (Span 1 column) */}
            <div className="p-5 sm:p-6 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors duration-200 flex flex-col justify-between">
              <div>
                <div className="h-10 w-10 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center mb-5">
                  <Users className="h-5 w-5" />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-2">Visual Deal Pipelines</h3>
                <p className="text-slate-600 leading-relaxed text-[13px]">
                  Drag and drop lead cards across custom stages to monitor class booking progressions.
                </p>
              </div>
              <div className="mt-6 flex gap-2">
                <span className="text-[11px] bg-slate-100 text-slate-600 font-medium px-2 py-1 rounded-md">CRM Pipelines</span>
              </div>
            </div>

            {/* Box 4 (Span 2 columns) */}
            <div className="md:col-span-2 p-5 sm:p-6 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors duration-200 flex flex-col justify-between">
              <div>
                <div className="h-10 w-10 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center mb-5">
                  <Globe className="h-5 w-5" />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-2">Seamless Stripe Billing Integration</h3>
                <p className="text-slate-600 leading-relaxed text-[13px] max-w-xl">
                  Connect Stripe accounts to handle member payments, sell trial packages, and orchestrate monthly recurring subscriptions directly from the centralized lead feed. No additional software required.
                </p>
              </div>
              <div className="mt-6 flex gap-2">
                <span className="text-[11px] bg-slate-100 text-slate-600 font-medium px-2 py-1 rounded-md">Trial Invoicing</span>
                <span className="text-[11px] bg-slate-100 text-slate-600 font-medium px-2 py-1 rounded-md">Autopay Schedules</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Footer ──────────────────────────────────── */}
      <footer className="bg-white text-slate-500">
        <div className="mx-auto max-w-[1440px] 2xl:max-w-[1800px] px-6 md:px-8 py-14">
          <div className="flex flex-col lg:flex-row justify-between gap-10 mb-10">
            {/* Brand */}
            <div className="max-w-xs text-left">
              <div className="flex items-center gap-2.5 mb-5">
                <img src="/logo.png" alt="1herosocial Logo" className="h-11 w-11 object-contain rounded-md" />
                <span className="text-lg font-semibold tracking-tight text-slate-900">1herosocial</span>
              </div>
              <p className="text-[13px] text-slate-500 leading-relaxed">
                The modern, central workspace built for multi-location fitness and wellness studios to optimize lead conversions.
              </p>
              {/* Contact Info */}
              <div className="mt-4 space-y-2 text-[13px] text-slate-500">
                <a href="tel:+6582274100" className="flex items-center gap-2 hover:text-slate-900 transition-colors">
                  <Phone className="h-3.5 w-3.5" /> +65 8227 4100
                </a>
                <a href="mailto:1herosocialai@gmail.com" className="flex items-center gap-2 hover:text-slate-900 transition-colors break-all">
                  <Mail className="h-3.5 w-3.5" /> 1herosocialai@gmail.com
                </a>
                <a href="https://maps.google.com/?q=461+Ang+Mo+Kio+Avenue+2,+Singapore+567886" target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 hover:text-slate-900 transition-colors">
                  <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" /> <span>461 Ang Mo Kio Ave 2, Singapore 567886</span>
                </a>
              </div>

              {/* Social Icons */}
              <div className="flex items-center gap-3.5 mt-6">
                <a href="#" aria-label="Instagram" className="text-slate-400 hover:text-slate-900 transition-colors">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4.5 w-4.5"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" /></svg>
                </a>
                <a href="https://www.facebook.com/share/1DC9m6HpZ8/?mibextid=wwXIfr" target="_blank" rel="noopener noreferrer" aria-label="Facebook" className="text-slate-400 hover:text-slate-900 transition-colors">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4.5 w-4.5"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" /></svg>
                </a>
                <a href="https://www.tiktok.com/@bft_tamanjurong?_r=1&_t=ZS-96tiNHuE5UC" target="_blank" rel="noopener noreferrer" aria-label="TikTok" className="text-slate-400 hover:text-slate-900 transition-colors">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4.5 w-4.5">
                    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.02 1.59 4.18.96 1.15 2.27 1.95 3.73 2.28-.01 1.42-.02 2.83-.02 4.25-1.58-.02-3.13-.53-4.42-1.46-.86-.62-1.56-1.44-2.06-2.39v7.94c0 1.25-.26 2.47-.79 3.59-.53 1.12-1.31 2.08-2.28 2.81-.97.74-2.11 1.26-3.32 1.51-1.21.25-2.47.24-3.68-.04-1.2-.28-2.32-.86-3.26-1.68-.94-.82-1.65-1.87-2.09-3.04C-.03 16.48-.09 15.2.1 13.98c.19-1.22.68-2.37 1.43-3.35.75-.98 1.74-1.74 2.87-2.21 1.13-.47 2.37-.67 3.58-.57.01 1.48.01 2.97.02 4.45-.6-.08-1.22-.03-1.8.14-.58.17-1.11.49-1.52.93-.42.44-.7 1-.82 1.6-.12.6-.07 1.23.14 1.8.21.57.58 1.07 1.07 1.44.49.37 1.08.59 1.7.63.62.04 1.24-.09 1.79-.38.56-.29 1.02-.73 1.34-1.28.32-.55.48-1.18.47-1.82V.02z" />
                  </svg>
                </a>
                <a href="#" aria-label="X (Twitter)" className="text-slate-400 hover:text-slate-900 transition-colors">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4.5 w-4.5"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.737-8.835L1.254 2.25H8.08l4.259 5.631 5.905-5.631zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
                </a>
              </div>
            </div>

            {/* Sitemap */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 text-[13px] text-left">
              <div>
                <h4 className="font-semibold text-slate-800 mb-3.5">Product</h4>
                <ul className="space-y-2.5 text-slate-500">
                  <li><a href="#features" className="hover:text-slate-900 transition-colors">Features</a></li>
                  <li><Link href="/pricing" className="hover:text-slate-900 transition-colors">Pricing</Link></li>
                  <li><a href="#simulator" className="hover:text-slate-900 transition-colors">Lead Stream</a></li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-slate-800 mb-3.5">Account</h4>
                <ul className="space-y-2.5 text-slate-500">
                  <li><Link href="/login" className="hover:text-slate-900 transition-colors">Log In</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-slate-800 mb-3.5">Legal</h4>
                <ul className="space-y-2.5 text-slate-500">
                  <li><Link href="/privacy" className="hover:text-slate-900 transition-colors">Privacy Policy</Link></li>
                  <li><Link href="/terms" className="hover:text-slate-900 transition-colors">Terms of Service</Link></li>
                  <li><Link href="/delete-account" className="hover:text-slate-900 transition-colors">Delete Account</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-slate-800 mb-3.5">Company</h4>
                <ul className="space-y-2.5 text-slate-500">
                  <li><Link href="/about" className="hover:text-slate-900 transition-colors">About Us</Link></li>
                  <li><a href="tel:+6582274100" className="hover:text-slate-900 transition-colors">+65 8227 4100</a></li>
                </ul>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-7 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-400">
            <p>© 2026 1herosocial. All rights reserved.</p>
            <p className="flex items-center gap-1.5">
              <img src="/web-app-manifest-192x192.png" alt="" className="h-4 w-4 rounded-sm" />
              Powered by{' '}
              <a href="https://infaira.ai/" target="_blank" rel="noopener noreferrer" className="hover:underline">
                Inf<span className="text-brand-500">AI</span>ra
              </a>
            </p>
            <p>Built for fitness &amp; wellness studios worldwide</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
