'use client';

import { Check, ChevronDown, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { fieldShell } from './fieldStyles';

export interface Country {
  iso: string;
  name: string;
  dial: string;
}

// ponytail: hand-kept list of common markets; swap for a full ISO list (or libphonenumber-js metadata) if needed.
export const COUNTRIES: Country[] = [
  ['SG', 'Singapore', '+65'], ['MY', 'Malaysia', '+60'], ['ID', 'Indonesia', '+62'], ['TH', 'Thailand', '+66'],
  ['PH', 'Philippines', '+63'], ['VN', 'Vietnam', '+84'], ['HK', 'Hong Kong', '+852'], ['TW', 'Taiwan', '+886'],
  ['CN', 'China', '+86'], ['JP', 'Japan', '+81'], ['KR', 'South Korea', '+82'], ['IN', 'India', '+91'],
  ['PK', 'Pakistan', '+92'], ['BD', 'Bangladesh', '+880'], ['LK', 'Sri Lanka', '+94'], ['AE', 'United Arab Emirates', '+971'],
  ['SA', 'Saudi Arabia', '+966'], ['QA', 'Qatar', '+974'], ['IL', 'Israel', '+972'], ['TR', 'Türkiye', '+90'],
  ['AU', 'Australia', '+61'], ['NZ', 'New Zealand', '+64'], ['US', 'United States', '+1'], ['CA', 'Canada', '+1'],
  ['MX', 'Mexico', '+52'], ['BR', 'Brazil', '+55'], ['AR', 'Argentina', '+54'], ['CL', 'Chile', '+56'],
  ['CO', 'Colombia', '+57'], ['GB', 'United Kingdom', '+44'], ['IE', 'Ireland', '+353'], ['FR', 'France', '+33'],
  ['DE', 'Germany', '+49'], ['NL', 'Netherlands', '+31'], ['BE', 'Belgium', '+32'], ['ES', 'Spain', '+34'],
  ['PT', 'Portugal', '+351'], ['IT', 'Italy', '+39'], ['CH', 'Switzerland', '+41'], ['AT', 'Austria', '+43'],
  ['SE', 'Sweden', '+46'], ['NO', 'Norway', '+47'], ['DK', 'Denmark', '+45'], ['FI', 'Finland', '+358'],
  ['PL', 'Poland', '+48'], ['GR', 'Greece', '+30'], ['ZA', 'South Africa', '+27'], ['NG', 'Nigeria', '+234'],
  ['KE', 'Kenya', '+254'], ['EG', 'Egypt', '+20'],
].map(([iso, name, dial]) => ({ iso: iso!, name: name!, dial: dial! }));

export const flagOf = (iso: string) => String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)));
export const countryByIso = (iso: string) => COUNTRIES.find((c) => c.iso === iso) ?? COUNTRIES[0]!;

/** Browser region (e.g. en-SG → SG) when we know it, else Singapore. */
export function defaultCountryIso(): string {
  if (typeof navigator === 'undefined') return 'SG';
  for (const tag of navigator.languages ?? [navigator.language]) {
    const region = tag.split('-')[1]?.toUpperCase();
    if (region && COUNTRIES.some((c) => c.iso === region)) return region;
  }
  return 'SG';
}

/** Searchable country picker showing flag, name and dialling code. The trigger shares the field style. */
export function CountryCombobox({ value, onChange, id }: { value: string; onChange: (iso: string) => void; id?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = countryByIso(value);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^\+/, '');
    if (!s) return COUNTRIES;
    return COUNTRIES.filter((c) => c.name.toLowerCase().includes(s) || c.iso.toLowerCase() === s || c.dial.slice(1).startsWith(s));
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);

  function pick(c: Country) {
    onChange(c.iso);
    setOpen(false);
    setQ('');
  }

  return (
    <div ref={wrap} className="relative shrink-0">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Country: ${current.name} ${current.dial}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(fieldShell('lg'), 'w-[112px] justify-between gap-1.5 px-3 outline-none focus-visible:border-site-ink2 focus-visible:ring-4 focus-visible:ring-site-ink2/[.06]')}
      >
        <span className="text-[17px] leading-none">{flagOf(current.iso)}</span>
        <span className="tabular-nums">{current.dial}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 text-[var(--text-secondary)] transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-30 w-[280px] overflow-hidden rounded-2xl border border-[var(--border-default)] bg-white shadow-xl dark:bg-zinc-900">
          <div className="flex items-center gap-2 border-b border-[var(--border-default)] px-3">
            <Search className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, matches.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); const c = matches[active]; if (c) pick(c); }
                else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
              }}
              placeholder="Search country or code"
              aria-label="Search country or code"
              className="h-11 w-full bg-transparent text-[14px] outline-none placeholder:text-zinc-400"
            />
          </div>
          <ul ref={list} role="listbox" className="max-h-64 overflow-y-auto p-1">
            {matches.length === 0 && <li className="px-3 py-4 text-center text-[14px] text-[var(--text-secondary)]">No country matches</li>}
            {matches.map((c, i) => (
              <li
                key={c.iso}
                role="option"
                aria-selected={c.iso === value}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => { e.preventDefault(); pick(c); }}
                className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px]', i === active && 'bg-zinc-100 dark:bg-white/10')}
              >
                <span className="text-[17px] leading-none">{flagOf(c.iso)}</span>
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span className="tabular-nums text-[var(--text-secondary)]">{c.dial}</span>
                {c.iso === value && <Check className="h-3.5 w-3.5" />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
