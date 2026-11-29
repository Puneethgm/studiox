'use client';

import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { brandColor, readableOn } from '@/lib/brand';
import { cn } from '@/lib/cn';
import { installPublicLeadMock } from '@/lib/mock/publicCampaign';
import { FIELD_ORDER, fieldError, guardLeft, sentKey, serverFieldErrors, validateLead, type FieldErrors, type FieldName } from './leadRules';

installPublicLeadMock(); // demo mode only

const CONTROL = 'h-11 rounded-[10px] text-[15px]';
type TextName = 'firstName' | 'lastName' | 'email' | 'phone';

export function LeadForm({
  studioSlug,
  campaignSlug,
  options,
  brandColor: brand,
  businessName,
  preview = false,
}: {
  studioSlug: string;
  campaignSlug: string;
  /** What the visitor can be interested in. With none, the question is hidden. */
  options: string[];
  brandColor: string;
  businessName: string;
  /** Admin previews: the real form, which never sends, checks or reads anything. */
  preview?: boolean;
}) {
  const router = useRouter();
  const uid = useId();
  const [values, setValues] = useState<Record<FieldName, string>>({ firstName: '', lastName: '', email: '', phone: '', choice: '', notes: '' });
  // The first option is selected until the visitor picks one (and again if the previews change the options).
  const choice = options.includes(values.choice) ? values.choice : options[0] ?? '';
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [guardMs, setGuardMs] = useState(0);
  const [focusField, setFocusField] = useState<FieldName | null>(null);
  const controls = useRef<Partial<Record<FieldName, HTMLElement | null>>>({});
  const touched = useRef(new Set<FieldName>());
  // What the server refused, so its message stays until that value changes.
  const refused = useRef<Partial<Record<FieldName, { value: string; message: string }>>>({});
  const storageKey = sentKey(studioSlug, campaignSlug);

  const readSent = () => { try { return localStorage.getItem(storageKey); } catch { return null; } };

  useEffect(() => {
    if (!preview) setGuardMs(guardLeft(readSent(), Date.now()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, storageKey]);

  useEffect(() => {
    if (guardMs <= 0) return;
    const t = setTimeout(() => setGuardMs(0), guardMs);
    return () => clearTimeout(t);
  }, [guardMs]);

  // After a 422: the fields are disabled while sending, so focus once they are enabled again.
  useEffect(() => {
    if (!focusField || sending) return;
    controls.current[focusField]?.focus();
    setFocusField(null);
  }, [focusField, sending]);

  const check = (name: FieldName, value: string) =>
    refused.current[name]?.value === value ? refused.current[name]!.message : fieldError(name, value);

  function change(name: FieldName, value: string) {
    touched.current.add(name);
    setValues((v) => ({ ...v, [name]: value }));
    // A message goes as soon as its field becomes valid.
    if (errors[name] && !check(name, value)) setErrors((x) => ({ ...x, [name]: undefined }));
  }

  function blur(name: FieldName) {
    if (preview || !touched.current.has(name)) return;
    setErrors((x) => ({ ...x, [name]: check(name, values[name]) }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (preview || sending) return;
    const left = guardLeft(readSent(), Date.now());
    if (left > 0) return setGuardMs(left);

    const lead = { ...values, choice };
    refused.current = {};
    const invalid = validateLead(lead);
    setErrors(invalid);
    setNotice('');
    const firstInvalid = FIELD_ORDER.find((n) => invalid[n]);
    if (firstInvalid) return controls.current[firstInvalid]?.focus();

    setSending(true);
    const base = `/l/${encodeURIComponent(studioSlug)}/${encodeURIComponent(campaignSlug)}`;
    let res: Response;
    try {
      res = await fetch(`/api/v1/public/studios/${encodeURIComponent(studioSlug)}/campaigns/${encodeURIComponent(campaignSlug)}/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: lead.firstName.trim(),
          lastName: lead.lastName.trim(),
          email: lead.email.trim(),
          phone: lead.phone.trim(),
          fitnessPlan: lead.choice, // the API's name for the chosen option
          goals: lead.notes,
        }),
      });
    } catch {
      setNotice('Couldn’t connect. Check your connection and try again.');
      return setSending(false);
    }

    if (res.ok) {
      try { localStorage.setItem(storageKey, String(Date.now())); } catch { /* private mode: no resend guard */ }
      // replace, so Back doesn't return to a filled form. Stays "Sending…" until the page changes.
      return router.replace(`${base}/thank-you`);
    }

    if (res.status === 422) {
      const body = (await res.json().catch(() => null)) as { details?: unknown; error?: string } | null;
      const fromServer = serverFieldErrors(body?.details);
      if (!options.length) delete fromServer.choice; // there is no field to put it under
      const firstRefused = FIELD_ORDER.find((n) => fromServer[n]);
      if (firstRefused) {
        for (const n of FIELD_ORDER) if (fromServer[n]) refused.current[n] = { value: lead[n], message: fromServer[n]! };
        setErrors(fromServer);
        setFocusField(firstRefused);
      } else {
        setNotice(body?.error || 'Check the highlighted fields.');
      }
    } else {
      setNotice('Something went wrong. Try again.');
    }
    setSending(false);
  }

  function sendAgain() {
    try { localStorage.removeItem(storageKey); } catch { /* nothing stored */ }
    setGuardMs(0);
  }

  const fieldProps = (name: FieldName) => ({
    id: `${uid}-${name}`,
    name,
    ref: (el: HTMLElement | null) => { controls.current[name] = el; },
    invalid: !!errors[name],
    'aria-describedby': errors[name] ? `${uid}-${name}-error` : undefined,
    onBlur: () => blur(name),
  });
  const row = (name: FieldName, label: string, control: ReactNode) => (
    <div className="min-w-0">
      <label htmlFor={`${uid}-${name}`} className="mb-1.5 block text-[13px] font-medium leading-[18px] text-site-ink2">{label}</label>
      {control}
      {errors[name] && <p id={`${uid}-${name}-error`} role="alert" className="mt-1.5 text-[12px] leading-4 text-red-600">{errors[name]}</p>}
    </div>
  );
  const text = (name: TextName, label: string, placeholder: string, autoComplete: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) =>
    row(name, label,
      <Input {...fieldProps(name)} {...extra} fieldSize="lg" className={CONTROL} placeholder={placeholder} autoComplete={autoComplete}
        value={values[name]} onChange={(e) => change(name, e.target.value)} />);

  const color = brandColor(brand);
  return (
    <form onSubmit={onSubmit} noValidate>
      <fieldset disabled={sending} className="min-w-0 space-y-3.5 sm:space-y-4">
        <div className="grid items-start gap-3.5 min-[480px]:grid-cols-2 sm:gap-4">
          {text('firstName', 'First name', 'Jane', 'given-name')}
          {text('lastName', 'Last name', 'Doe', 'family-name')}
        </div>
        {text('email', 'Email', 'you@example.com', 'email', { type: 'email', inputMode: 'email' })}
        {text('phone', 'Phone', 'Your phone number', 'tel', { type: 'tel', inputMode: 'tel' })}
        {options.length > 0 && row('choice', 'What are you interested in?',
          <Select {...fieldProps('choice')} fieldSize="lg" className={CONTROL} value={choice} onChange={(e) => change('choice', e.target.value)}>
            {options.map((o) => <option key={o} value={o}>{o}</option>)}
          </Select>)}
        {row('notes', 'Anything we should know? (optional)',
          <Textarea {...fieldProps('notes')} rows={3} className="resize-none rounded-[10px] text-[15px]" placeholder="e.g. a preferred day or time"
            value={values.notes} onChange={(e) => change('notes', e.target.value)} />)}
      </fieldset>

      <div className="mt-5">
        {notice && <p role="alert" className="mb-3 rounded-[10px] bg-rose-50 px-3.5 py-2.5 text-[13px] leading-5 text-rose-800">{notice}</p>}
        {guardMs > 0 ? (
          <p role="status" className="py-2 text-center text-[13px] leading-5 text-[#6B6862]">
            You’ve just sent your details. {businessName} will be in touch soon.{' '}
            <button type="button" onClick={sendAgain} className="rounded-md font-medium text-site-ink2 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2">Send again</button>
          </p>
        ) : (
          <button
            type="submit"
            disabled={sending}
            aria-busy={sending}
            className={cn(
              'flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-medium transition-opacity hover:opacity-[.92]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2 focus-visible:ring-offset-2 disabled:cursor-progress disabled:opacity-80',
            )}
            style={{ background: color, color: readableOn(color) }}
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {sending ? 'Sending…' : 'Get in touch'}
          </button>
        )}
        <p className="mt-3 text-center text-[12px] leading-4 text-[#6B6862]">We’ll only use this to reply to you.</p>
      </div>
    </form>
  );
}
