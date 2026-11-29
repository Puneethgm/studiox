'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { CountryCombobox, COUNTRIES } from '@/components/ui/CountryCombobox';
import { Field, TextField } from '@/components/ui/Field';
import { FormCard } from '@/components/ui/FormCard';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { useSaveStudio, type GeneralStudio } from './useSaveStudio';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ───────── Business identity ─────────

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      toast('Couldn’t copy', 'error');
    }
  }
  return <IconButton label={`Copy ${label}`} className="mr-0.5" onClick={copy}>{done ? <Check /> : <Copy />}</IconButton>;
}

function ReadOnlyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      {(id, d) => <TextField id={id} aria-describedby={d} fieldSize="dense" readOnly value={value} onFocus={(e) => e.currentTarget.select()} suffix={<CopyButton value={value} label={label.toLowerCase()} />} />}
    </Field>
  );
}

export function IdentityCard({ studio }: { studio: GeneralStudio }) {
  const save = useSaveStudio(studio);
  return (
    <FormCard
      title="Business identity"
      initial={{ name: studio.name }}
      validate={(v) => (v.name.trim() ? {} : { name: 'Enter the business name.' })}
      onSave={(v) => save({ name: v.name.trim() })}
    >
      {({ values, set, errors }) => (
        <>
          <Field label="Business name" hint="Shown across your dashboard and public pages." error={errors.name}>
            {(id, d) => <Input id={id} aria-describedby={d} fieldSize="dense" autoComplete="organization" value={values.name} invalid={!!errors.name} onChange={(e) => set('name', e.target.value)} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <ReadOnlyField label="Business slug" value={studio.slug} hint="Used in your public links. Can’t be changed." />
            <ReadOnlyField label="Business ID" value={studio.id} hint="Used internally and in the API." />
          </div>
        </>
      )}
    </FormCard>
  );
}

// ───────── Contact ─────────

// The business's country isn't a field on the API, so the best guess comes from its currency, then the browser's language.
const COUNTRY_OF_CURRENCY: Record<string, string> = {
  USD: 'US', GBP: 'GB', AUD: 'AU', SGD: 'SG', MYR: 'MY', INR: 'IN', CAD: 'CA', NZD: 'NZ', HKD: 'HK', AED: 'AE', CHF: 'CH', ZAR: 'ZA', PHP: 'PH',
};
const BY_DIAL_LENGTH = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);

export function guessCountry(currency: string | undefined, acceptLanguage: string): string {
  const fromCurrency = COUNTRY_OF_CURRENCY[currency ?? ''];
  if (fromCurrency) return fromCurrency;
  for (const tag of acceptLanguage.split(',')) {
    const region = tag.split(';')[0]!.trim().split('-')[1]?.toUpperCase();
    if (region && COUNTRIES.some((c) => c.iso === region)) return region;
  }
  return 'US'; // ponytail: last resort when neither is known; add a country field to the business and use it instead
}

/** "+1 555 0101" → { country: 'US', number: '555 0101' }. A number with no known prefix stays whole, with the guessed country. */
export function splitPhone(phone: string, guess: string) {
  const p = phone.replace(/\s+/g, ' ').trim();
  const match = BY_DIAL_LENGTH.find((c) => p.startsWith(c.dial));
  if (!match) return { country: guess, number: p };
  // Several countries share a dial code (+1): keep the guessed one when it has that code.
  const country = COUNTRIES.find((c) => c.iso === guess && c.dial === match.dial) ?? match;
  return { country: country.iso, number: p.slice(match.dial.length).trim() };
}

export function joinPhone(iso: string, number: string): string {
  const n = number.replace(/\s+/g, ' ').trim();
  if (!n) return '';
  return n.startsWith('+') ? n : `${COUNTRIES.find((c) => c.iso === iso)?.dial ?? ''} ${n}`.trim();
}

export function ContactCard({ studio, acceptLanguage }: { studio: GeneralStudio; acceptLanguage: string }) {
  const save = useSaveStudio(studio);
  const initial = { contactEmail: studio.contactEmail ?? '', ...splitPhone(studio.contactPhone ?? '', guessCountry(studio.currency, acceptLanguage)) };
  return (
    <FormCard
      title="Contact"
      initial={initial}
      validate={(v) => {
        const digits = v.number.replace(/\D/g, '').length;
        return {
          ...(v.contactEmail.trim() && !EMAIL_RE.test(v.contactEmail.trim()) ? { contactEmail: 'Enter a valid email address.' } : {}),
          // ponytail: digit-count check only; use libphonenumber-js for per-country rules if it's added to the repo.
          ...(v.number.trim() && (digits < 6 || digits > 15) ? { number: 'Enter a valid phone number.' } : {}),
        };
      }}
      onSave={async (v) => {
        const res = await save({ contactEmail: v.contactEmail.trim(), contactPhone: joinPhone(v.country, v.number) });
        if (res.ok) return res;
        const f = res.fieldErrors;
        return { ...res, fieldErrors: f && { ...(f.contactEmail ? { contactEmail: f.contactEmail } : {}), ...(f.contactPhone ? { number: f.contactPhone } : {}) } };
      }}
    >
      {({ values, set, errors }) => (
        <div className="grid gap-4 xl:grid-cols-2">
          <Field label="Email" error={errors.contactEmail}>
            {(id, d) => <Input id={id} aria-describedby={d} fieldSize="dense" type="email" inputMode="email" autoComplete="email" placeholder="hello@yourbusiness.com" value={values.contactEmail} invalid={!!errors.contactEmail} onChange={(e) => set('contactEmail', e.target.value)} />}
          </Field>
          <Field label="Phone" hint="Country code, then your number." error={errors.number}>
            {(id, d) => (
              <div className="flex gap-2">
                {/* The shared country picker is 44px tall; match the 36px settings fields. */}
                <div className="[&>div>button]:h-9 [&>div>button]:text-[14px]"><CountryCombobox value={values.country} onChange={(iso) => set('country', iso)} /></div>
                <TextField id={id} aria-describedby={d} fieldSize="dense" shellClassName="min-w-0 flex-1" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="555 0101" value={values.number} invalid={!!errors.number} onChange={(e) => set('number', e.target.value)} />
              </div>
            )}
          </Field>
        </div>
      )}
    </FormCard>
  );
}

// ───────── Money ─────────

// Two-decimal currencies only: amounts are stored in minor units (cents), so zero-decimal ones (JPY, KRW) would be 100x off.
// ponytail: unverified that the API accepts every code below (it takes the four it always had: SGD, MYR, USD, INR); trim the list if it refuses one.
const CURRENCIES: Record<string, string> = {
  SGD: 'Singapore Dollar', MYR: 'Malaysian Ringgit', USD: 'US Dollar', INR: 'Indian Rupee', GBP: 'British Pound', AUD: 'Australian Dollar', EUR: 'Euro',
  CAD: 'Canadian Dollar', NZD: 'New Zealand Dollar', HKD: 'Hong Kong Dollar', AED: 'UAE Dirham', CHF: 'Swiss Franc', ZAR: 'South African Rand', PHP: 'Philippine Peso',
};
const currencyLabel = (code: string) => (CURRENCIES[code] ? `${code} — ${CURRENCIES[code]}` : code);
const AMOUNT_RE = /^\d{1,7}(\.\d{1,2})?$/;

export function MoneyCard({ studio }: { studio: GeneralStudio }) {
  const save = useSaveStudio(studio);
  const stored = studio.currency ?? '';
  // The stored currency is always an option, so a business in an unlisted currency still shows it.
  const options = !stored || CURRENCIES[stored] ? Object.keys(CURRENCIES) : [stored, ...Object.keys(CURRENCIES)];
  return (
    <FormCard
      title="Money"
      initial={{ currency: stored, trial: ((studio.trialAmountSgd ?? 0) / 100).toFixed(2) }}
      validate={(v) => ({
        ...(v.currency ? {} : { currency: 'Choose a currency.' }),
        ...(AMOUNT_RE.test(v.trial.trim()) ? {} : { trial: 'Enter an amount like 15.00, or 0.' }),
      })}
      // Stored in minor units: 15.00 is 1500.
      onSave={(v) => save({ currency: v.currency, trialAmountSgd: Math.round(Number(v.trial.trim()) * 100) })}
    >
      {({ values, set, errors }) => (
        <div className="grid gap-4 xl:grid-cols-2">
          <Field label="Currency" hint="Applies to the trial price and all plan prices. Changing it doesn’t convert existing amounts, so re-enter them in the new currency." error={errors.currency}>
            {(id, d) => (
              <Select id={id} aria-describedby={d} fieldSize="dense" value={values.currency} invalid={!!errors.currency} onChange={(e) => set('currency', e.target.value)}>
                {!values.currency && <option value="" disabled>Choose a currency</option>}
                {options.map((c) => <option key={c} value={c}>{currencyLabel(c)}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Trial price" hint="The price shown and charged on your trial payment page. If you leave it at 0, the page uses your lowest active plan price instead (or 25.00 when you have none)." error={errors.trial}>
            {(id, d) => (
              <TextField id={id} aria-describedby={d} fieldSize="dense" inputMode="decimal" autoComplete="off" value={values.trial} invalid={!!errors.trial}
                onChange={(e) => set('trial', e.target.value)}
                onBlur={() => AMOUNT_RE.test(values.trial.trim()) && set('trial', Number(values.trial.trim()).toFixed(2))}
                suffix={<span className="shrink-0 pr-3.5 text-[14px] text-[var(--text-secondary)]">{values.currency}</span>} />
            )}
          </Field>
        </div>
      )}
    </FormCard>
  );
}
