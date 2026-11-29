"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, Inbox, Zap } from "lucide-react";
import { SiteLogo } from "@/components/site/Logo";
import { SkyCloud, SkyLayers } from "@/components/site/Sky";
import { siteFontClass } from "@/components/site/fonts";
import { SiteSound } from "@/components/site/SiteSound";
import { SUPPORT_EMAIL } from '@/lib/siteConfig';
import { PRODUCT } from '@/config/InfAIraSocial';

const DEMO = `mailto:${PRODUCT.salesEmail}?subject=See%20${PRODUCT.legalName}%20in%20action`;
const PARTNER = `mailto:${PRODUCT.salesEmail}?subject=Partnering%20with%20${PRODUCT.legalName}`;
const ACCESS = `mailto:${PRODUCT.salesEmail}?subject=Early%20Access%20to%20${PRODUCT.legalName}`;

const FEATURES = [
  { icon: Inbox, title: "Omnichannel inbox", desc: "WhatsApp, Instagram, Facebook and web leads land in one inbox. Never miss a message again.", tint: "bg-site-blush" },
  { icon: BookOpen, title: "AI trained on your business", desc: "Teach an agent your prices, hours and FAQs. It answers enquiries and books appointments around the clock.", tint: "bg-site-mint" },
  { icon: Zap, title: "Instant follow-ups", desc: "Capture leads from every funnel and send a personal WhatsApp follow-up while interest is still hot.", tint: "bg-site-butter" },
];

const LEADS = [
  { name: "Sarah J.", status: "Replied via WhatsApp", time: "2 min ago", tint: "bg-site-mint" },
  { name: "Mike T.", status: "Auto-booked an appointment", time: "15 min ago", tint: "bg-site-sky" },
  { name: "Emily R.", status: "AI follow-up sent", time: "1 hour ago", tint: "bg-site-peach" },
];

export default function PitchPage() {
  return (
    <main className={`${siteFontClass} min-h-screen overflow-x-hidden bg-site-paper text-site-ink selection:bg-site-blush`}>
      <SiteSound />
      <section className="px-3 pt-3 sm:px-4 sm:pt-4">
        <div className="relative isolate mx-auto max-w-[1400px] overflow-clip rounded-[24px] px-4 pb-0 pt-6 sm:px-8">
          <SkyLayers />
          <SkyCloud variant={2} className="right-[-260px] top-[80px] w-[500px]" />
          <SkyCloud variant={1} className="left-[-240px] top-[300px] w-[480px]" />
          <nav className="relative z-10 flex items-center justify-between">
            <Link href="/" className="rounded-full bg-white/70 px-4 py-2 backdrop-blur"><SiteLogo className="h-7 w-auto" /></Link>
            <a href={PARTNER} className="site-shadow-sm rounded-full bg-white/85 px-5 py-2.5 text-[14px] font-medium">Partner with us</a>
          </nav>

          <div className="relative z-10 mx-auto max-w-[900px] pb-20 pt-20 text-center sm:pt-28">
            <span className="site-shadow-sm inline-flex items-center gap-2 rounded-full bg-white/75 px-3.5 py-1.5 text-[13px] text-slate-700">
              <span className="h-2 w-2 animate-pulse rounded-full bg-site-pulse" /> The orchestration layer for customer conversations
            </span>
            <h1 className="mx-auto mt-7 max-w-[16ch] font-display text-[52px] leading-[0.95] tracking-[-0.025em] sm:text-[84px]">
              Turn every conversation into <em className="italic">growth</em>
            </h1>
            <p className="mx-auto mt-6 max-w-[56ch] text-[16px] leading-relaxed text-slate-700 sm:text-[18px]">
              {PRODUCT.name} connects WhatsApp, Meta and your CRM into one intelligent layer. Never miss a lead, automate follow-ups with AI, and scale effortlessly.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-2.5">
              <a href={DEMO} className="inline-flex items-center gap-2 rounded-full bg-site-ink px-6 py-3.5 text-[15px] font-medium text-white transition-transform hover:-translate-y-0.5">
                See it in action <ArrowRight className="h-4 w-4" />
              </a>
              <a href="#dashboard-preview" className="site-shadow-sm rounded-full bg-white/85 px-6 py-3.5 text-[15px] font-medium transition-transform hover:-translate-y-0.5">
                Preview the dashboard
              </a>
            </div>
          </div>

          {/* Dashboard preview */}
          <div id="dashboard-preview" className="relative z-10 mx-auto max-w-[1040px] translate-y-8 scroll-mt-10">
            <div className="site-shadow-block overflow-hidden rounded-2xl bg-white">
              <div className="flex h-9 items-center gap-1.5 border-b border-slate-100 bg-[#FBFAF8] px-3.5">
                <i className="h-2.5 w-2.5 rounded-full bg-[#E6E1D8]" /><i className="h-2.5 w-2.5 rounded-full bg-[#E6E1D8]" /><i className="h-2.5 w-2.5 rounded-full bg-[#E6E1D8]" />
                <span className="mx-auto -translate-x-5 rounded-md bg-[#F2EFE9] px-3 py-0.5 text-[11.5px] text-slate-500">app.{PRODUCT.domain}</span>
              </div>
              <div className="grid gap-5 p-5 sm:p-7 md:grid-cols-3">
                <div className="md:col-span-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[17px] font-semibold">Active leads</h3>
                    <span className="rounded-full bg-site-mint px-2.5 py-1 text-[11px] font-medium text-emerald-900">AI agent live</span>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {LEADS.map((l) => (
                      <div key={l.name} className="flex items-center gap-3 rounded-xl bg-[#FAF8F5] p-3.5">
                        <span className={`grid h-10 w-10 place-items-center rounded-full text-[12px] font-semibold ${l.tint}`}>{l.name.split(" ").map((s) => s[0]).join("")}</span>
                        <div className="flex-1"><p className="text-[14px] font-semibold">{l.name}</p><p className="text-[12.5px] text-slate-500">{l.status}</p></div>
                        <span className="text-[12px] text-slate-400">{l.time}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  <h3 className="text-[17px] font-semibold">Business health</h3>
                  <div className="rounded-xl bg-site-sky p-4"><p className="text-[12.5px] text-slate-600">Conversion rate</p><p className="mt-1 text-[34px] font-semibold tracking-tight">42.8%</p><p className="text-[12px] text-emerald-800">+12.5% this week</p></div>
                  <div className="rounded-xl bg-[#FAF8F5] p-4"><p className="text-[12.5px] text-slate-600">AI-handled messages</p><p className="mt-1 text-[28px] font-semibold tracking-tight">1,204</p><p className="text-[12px] text-slate-500">Hours saved: 45h</p></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="px-4 pt-28 sm:px-6">
        <div className="mx-auto max-w-[1200px] text-center">
          <h2 className="mx-auto max-w-[20ch] font-display text-[40px] leading-[1.04] tracking-[-0.02em] sm:text-[56px]">
            Stop managing tools. Start <em className="italic">running</em> your business.
          </h2>
          <div className="mt-12 grid gap-4 text-left md:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, desc, tint }) => (
              <div key={title} className={`site-grain rounded-[28px] p-7 ${tint}`}>
                <span className="site-shadow-sm grid h-11 w-11 place-items-center rounded-xl bg-white/80"><Icon className="h-5 w-5" strokeWidth={1.7} /></span>
                <h3 className="mt-5 text-[18px] font-semibold">{title}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-slate-700">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-3 pt-24 sm:px-6">
        <div className="site-grain mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-8 rounded-[32px] bg-[#111216] px-8 py-14 text-white md:flex-row md:px-14">
          <div className="max-w-[34ch] text-center md:text-left">
            <h2 className="font-display text-[38px] leading-[1.02] tracking-[-0.02em] sm:text-[50px]">
              Ready to lead your <em className="italic text-site-pulse">local market</em>?
            </h2>
            <p className="mt-4 text-[16px] text-white/65">Automate your customer communication and keep every calendar full, on autopilot.</p>
          </div>
          <a href={ACCESS} className="shrink-0 rounded-full bg-white px-7 py-4 text-[15px] font-medium text-site-ink transition-transform hover:-translate-y-0.5">Get early access</a>
        </div>
      </section>

      <footer className="mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-4 px-6 py-12 text-[13px] text-slate-500 md:flex-row">
        <div className="flex items-center gap-3"><SiteLogo className="h-7 w-auto text-site-ink" /> © {new Date().getFullYear()} {PRODUCT.name}. All rights reserved.</div>
        <div className="flex gap-6">
          <Link href="/privacy" className="hover:text-site-ink">Privacy</Link>
          <Link href="/terms" className="hover:text-site-ink">Terms</Link>
          <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-site-ink">Contact</a>
        </div>
      </footer>
    </main>
  );
}
