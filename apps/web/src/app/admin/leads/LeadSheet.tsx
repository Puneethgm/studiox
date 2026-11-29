'use client';

// The platform Leads page's quick look: one lead in a side sheet (a bottom sheet on a phone), from the fields the list
// call already returns. Previous / Next and the up and down arrows step through the rows on the page; Escape closes.

import { Bell, ChevronDown, ChevronUp, Copy, Flame, Hand, Moon, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { buttonClass } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import type { Lead } from '@/lib/types';
import { fmtDate, leadBusiness, leadName } from './data';
import { JourneyDots, Source, StatusPill } from './parts';

/** True on screens under 640px, where the sheet comes up from the bottom. */
function useIsPhone() {
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 639px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 639px)');
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Couldn’t copy', 'error'); }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-site-ink/[0.07] px-6 py-4">
      <h3 className="mb-1.5 text-[13px] leading-5 text-site-ink/60">{title}</h3>
      {children}
    </section>
  );
}

/** Up to six lines; "Show more" only when there is more. */
function Ask({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => { const el = ref.current; if (el && !all) setLong(el.scrollHeight > el.clientHeight + 1); }, [text, all]);
  return (
    <>
      <p ref={ref} className={cn('whitespace-pre-line break-words text-[14px] leading-6 text-site-ink2', !all && 'line-clamp-6')}>{text}</p>
      {(long || all) && <button type="button" onClick={() => setAll(!all)} className="mt-1 rounded text-[13px] text-site-ink/70 underline underline-offset-4 outline-none hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30">{all ? 'Show less' : 'Show more'}</button>}
    </>
  );
}

function ContactRow({ value, what }: { value: string; what: string }) {
  return (
    <div className="flex min-h-9 items-center gap-2">
      <span className="min-w-0 flex-1 break-words text-[14px] text-site-ink2">{value}</span>
      <IconButton label={`Copy ${what}`} title={undefined} onClick={() => void copy(value)}><Copy /></IconButton>
    </div>
  );
}

const FLAG_ROW = 'flex items-center gap-2 text-[14px] text-site-ink2';

export interface LeadSheetProps {
  /** null while it is being fetched, or when it couldn't be. */
  lead: Lead | null;
  state: 'ready' | 'loading' | 'missing';
  logo?: string;
  /** Its place in the loaded list; null when it isn't one of those rows. */
  position: { index: number; total: number } | null;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
}

export function LeadSheet({ lead: l, state, logo, position, onStep, onClose }: LeadSheetProps) {
  const phone = useIsPhone();
  const canPrev = !!position && position.index > 0;
  const canNext = !!position && position.index < position.total - 1;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      if (e.key === 'ArrowUp' ? canPrev : canNext) onStep(e.key === 'ArrowUp' ? -1 : 1);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canPrev, canNext, onStep]);

  const name = l ? leadName(l) : '';
  const email = l?.email?.trim(), phoneNo = l?.phone?.trim(), wants = l?.fitnessPlan?.trim(), ask = l?.goals?.trim(), notes = l?.notes?.trim();
  const tags = (l?.tags ?? []).filter((t) => t.trim());
  const reminder = l?.reminderAt && !Number.isNaN(Date.parse(l.reminderAt)) ? l.reminderAt : '';
  const hasFlags = !!(l && (l.hotLead || l.needsManualFollowup || reminder || l.dndEnabled));
  const facts: [string, React.ReactNode][] = !l ? [] : [
    ['Attempts', l.contactAttempts ?? 0],
    ...(l.lastContactedAt ? [['Last contacted', fmtDate(l.lastContactedAt)] as [string, React.ReactNode]] : []),
    ['Created', fmtDate(l.createdAt)],
    ...(l.source?.trim() ? [['Source', <Source key="s" raw={l.source} />] as [string, React.ReactNode]] : []),
  ];

  return (
    <Sheet
      open onClose={onClose} title="Lead quick look" bare narrow fullBelow="sm" side={phone ? 'bottom' : 'right'}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {l ? <Link href={`/admin/studios/${l.studioId}/leads/${l.id}`} className={buttonClass('primary', 'md')}>Open lead</Link> : <span />}
          <div className="flex items-center gap-1.5">
            {position && <span className="mr-1 text-[13px] tabular-nums text-site-ink/55">{position.index + 1} of {position.total}</span>}
            <IconButton size="md" className="border border-site-ink/15 bg-white" label="Previous lead" title={undefined} disabled={!canPrev} onClick={() => onStep(-1)}><ChevronUp /></IconButton>
            <IconButton size="md" className="border border-site-ink/15 bg-white" label="Next lead" title={undefined} disabled={!canNext} onClick={() => onStep(1)}><ChevronDown /></IconButton>
          </div>
        </div>
      }
    >
      <div data-lead-sheet>
        <header className="sticky top-0 z-10 flex items-start gap-3 bg-site-paper px-6 pb-4 pt-5">
          {l && (logo
            // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, from its settings
            ? <img src={logo} alt="" className="h-10 w-10 shrink-0 rounded-[10px] object-cover" />
            : <InitialsTile name={leadBusiness(l)} />)}
          <div className="min-w-0 flex-1" aria-live="polite">
            <h2 className="break-words font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">{l ? name : state === 'loading' ? 'Loading…' : 'Lead not found'}</h2>
            {l && (
              <>
                <div className="mt-1.5 flex items-center gap-2"><JourneyDots status={l.status} /><StatusPill status={l.status} /></div>
                <p className="mt-1.5 break-words text-[13px] leading-5 text-site-ink/60">{[leadBusiness(l), l.campaignName?.trim()].filter(Boolean).join(' · ')}</p>
              </>
            )}
          </div>
          <IconButton size="md" label="Close" title={undefined} onClick={onClose}><X /></IconButton>
        </header>

        {state === 'missing' && <p className="border-t border-site-ink/[0.07] px-6 py-4 text-[14px] text-site-ink/70">This lead isn’t in the list on this page, and it couldn’t be loaded. Close this to go back to the list.</p>}
        {state === 'loading' && (
          <div role="status" aria-label="Loading the lead" className="animate-pulse space-y-3 border-t border-site-ink/[0.07] px-6 py-5">
            {[220, 180, 260, 140].map((w) => <div key={w} className="h-3.5 rounded bg-site-ink/[.07]" style={{ width: w, maxWidth: '100%' }} />)}
          </div>
        )}
        {l && (
          <>
            {(email || phoneNo) && <Section title="Contact">{email && <ContactRow value={email} what="email" />}{phoneNo && <ContactRow value={phoneNo} what="phone" />}</Section>}
            {wants && <Section title="What they want"><p className="break-words text-[14px] leading-6 text-site-ink2">{wants}</p></Section>}
            {ask && <Section title="Their ask"><Ask key={l.id} text={ask} /></Section>}
            {notes && <Section title="Notes"><p className="whitespace-pre-line break-words text-[14px] leading-6 text-site-ink2">{notes}</p></Section>}
            {tags.length > 0 && <Section title="Tags"><ul className="flex flex-wrap gap-1.5">{tags.map((t) => <li key={t} className="inline-flex h-6 items-center rounded-full bg-site-ink/[.06] px-3 text-[13px] text-site-ink2">{t}</li>)}</ul></Section>}
            {hasFlags && (
              <Section title="Flags">
                <ul className="space-y-1.5">
                  {l.hotLead && <li className={FLAG_ROW}><Flame className="h-4 w-4 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" />Hot lead</li>}
                  {l.needsManualFollowup && <li className={FLAG_ROW}><Hand className="h-4 w-4 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" />Needs a person</li>}
                  {reminder && <li className={FLAG_ROW}><Bell className={cn('h-4 w-4', Date.parse(reminder) <= Date.now() ? 'text-rose-500' : 'text-site-ink/70')} strokeWidth={1.75} aria-hidden="true" />Reminder due {fmtDate(reminder)}</li>}
                  {l.dndEnabled && <li className={FLAG_ROW}><Moon className="h-4 w-4 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" />Do not disturb</li>}
                </ul>
              </Section>
            )}
            <section className="border-t border-site-ink/[0.07] px-6 py-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                {facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[13px] leading-5 text-site-ink/60">{k}</dt><dd className="text-[14px] leading-6 tabular-nums text-site-ink2">{v}</dd></div>)}
              </dl>
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}
