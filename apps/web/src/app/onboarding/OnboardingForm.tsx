'use client';

// Workspace setup after payment. There is no known endpoint that describes the Stripe checkout session, so the page can't show
// the plan or the sign-in email up front, and learns that a link is expired or used only from the answer to "Complete setup".

import { useRouter, useSearchParams } from 'next/navigation';
import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes } from 'react';
import { Check, CheckCircle2, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { Input } from '@/components/ui/Input';
import { FieldError, Label } from '@/components/ui/Label';
import { Tooltip } from '@/components/ui/Tooltip';
import { AUTH_BODY, AUTH_INPUT, AUTH_INPUT_INVALID, AUTH_LABEL, AUTH_PRIMARY, AuthLinkButton, AuthTile, AuthTitle } from '@/components/site/AuthCardParts';
import { PasswordField, PasswordRules, passwordRulesMet } from '@/components/site/PasswordParts';
import { cn } from '@/lib/cn';
import { PHONE_COUNTRIES, defaultPhoneCountry, phoneCountry, type PhoneCountry } from '@/lib/countries';
import { PROVISION_PATH, installProvisionMock } from '@/lib/mock/publicOnboarding';
import { SUPPORT_EMAIL } from '@/lib/siteConfig';
import { emailFrom, loginHref, phoneDigits, readProvisionError, toE164, type ProvisionError, type ProvisionField } from './logic';
import { PRODUCT } from '@/config/InfAIraSocial';

// Demo mode: answers the provision call, with real 4xx replies (no-op otherwise).
installProvisionMock();

type View = 'form' | 'done' | 'expired' | 'used';
/** The box above the button: the server's own words, our fallback (with a support link), or no connection. */
type Failure = { text: string } | 'fallback' | null;

const REDIRECT_SECONDS = 3;
const NETWORK_FAILED = 'Couldn’t reach us. Check your connection and try again.';
const SUPPORT_LINK = `mailto:${SUPPORT_EMAIL}`;
const FIELD_ORDER: [ProvisionField, string][] = [['studioName', 'studioName'], ['contactPhone', 'phone'], ['adminPassword', 'adminPassword']];
const COUNTRY_ITEMS = PHONE_COUNTRIES.map((c) => ({ id: c.iso, label: `${c.name} ${c.dial}`, tile: false }));
const focusField = (id: string) => document.getElementById(id)?.focus();
const field = (invalid: boolean) => cn(AUTH_INPUT, invalid && AUTH_INPUT_INVALID);

/**
 * The closed picker: the code alone, with the country's name in a tooltip and for screen readers. The tooltip wraps only this
 * button: around the whole picker it also opened over the list, because focus in the (portalled) search box bubbles up in React.
 */
const CountryButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { country: PhoneCountry }>(function CountryButton({ country, ...rest }, ref) {
  return (
    <Tooltip label={country.name}>
      <button ref={ref} {...rest} type="button" role="combobox" aria-label={`Country code, ${country.name}`}
        className="flex h-12 w-[88px] shrink-0 items-center justify-between gap-1 rounded-xl border border-slate-200 bg-white pl-3 pr-2.5 text-[15px] text-site-ink outline-none transition-colors hover:border-slate-300 focus-visible:border-site-ink focus-visible:ring-4 focus-visible:ring-site-sky disabled:cursor-not-allowed disabled:opacity-60">
        <span className="tabular-nums">{country.dial}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      </button>
    </Tooltip>
  );
});

export function OnboardingForm() {
  const router = useRouter();
  const sessionId = useSearchParams().get('session_id')?.trim() ?? '';
  const [view, setView] = useState<View>('form');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('SG');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [server, setServer] = useState<ProvisionError['fields']>({});
  const [failure, setFailure] = useState<Failure>(null);
  const [email, setEmail] = useState<string>();
  const [redirectIn, setRedirectIn] = useState(REDIRECT_SECONDS);

  useEffect(() => { setCountry(defaultPhoneCountry(Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.languages ?? [navigator.language])); }, []);

  // The country list opens as wide as the phone row, under it.
  const phoneRow = useRef<HTMLDivElement>(null);
  const [rowWidth, setRowWidth] = useState(0);
  useEffect(() => {
    const el = phoneRow.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRowWidth(el.offsetWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, [view, sessionId]);

  // After success: count down, then go to sign in. "Go to sign in" skips the wait (leaving the page cancels the timer).
  useEffect(() => {
    if (view !== 'done') return;
    if (redirectIn <= 0) { router.push(loginHref(email)); return; }
    const t = setTimeout(() => setRedirectIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [view, redirectIn, email, router]);

  useEffect(() => { if (view === 'expired') document.title = `Link expired · ${PRODUCT.name}`; }, [view]);

  // A field the server refused is focused once the form is enabled again.
  const refused = useRef('');
  useEffect(() => {
    if (submitting || !refused.current) return;
    focusField(refused.current);
    refused.current = '';
  }, [submitting]);

  const digits = phoneDigits(phone);
  const nameError = attempted && !name.trim() ? 'Enter your business name' : server.studioName;
  const phoneError = attempted && !digits ? 'Enter a valid phone number' : server.contactPhone;
  const mismatch = confirmTouched && confirm !== password;
  const picked = phoneCountry(country);
  const clear = (key: ProvisionField) => setServer((s) => (s[key] ? { ...s, [key]: undefined } : s));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setAttempted(true);
    setConfirmTouched(true);
    if (!name.trim()) return focusField('studioName');
    if (!digits) return focusField('phone');
    if (!passwordRulesMet(password)) return focusField('adminPassword');
    if (confirm !== password) return focusField('confirmPassword');
    setServer({});
    setFailure(null);
    setSubmitting(true);
    let res: Response;
    try {
      // A plain fetch on purpose: this page is public (the customer has no account yet), so there is no session or CSRF token to send.
      res = await fetch(PROVISION_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, studioName: name.trim(), contactPhone: toE164(picked, digits), adminPassword: password }),
      });
    } catch {
      setFailure({ text: NETWORK_FAILED });
      setSubmitting(false);
      return;
    }
    const body: unknown = await res.json().catch(() => null);
    if (res.ok) {
      setSubmitting(false);
      setEmail(emailFrom(body));
      setPassword('');
      setConfirm('');
      setView('done');
      return;
    }
    const problem = readProvisionError(res.status, body);
    if (problem.state) return setView(problem.state);
    setServer(problem.fields);
    const first = FIELD_ORDER.find(([key]) => problem.fields[key]);
    setFailure(problem.message ? { text: problem.message } : first ? null : 'fallback');
    refused.current = first?.[1] ?? '';
    setSubmitting(false);
  }

  if (!sessionId) {
    return (
      <div className="text-center">
        <AuthTitle>Invalid link</AuthTitle>
        <p className={AUTH_BODY}>This setup link is incomplete. Open the link from your payment confirmation email.</p>
        <AuthLinkButton href={SUPPORT_LINK} variant="secondary">Contact support</AuthLinkButton>
      </div>
    );
  }

  if (view === 'expired') {
    return (
      <div className="text-center">
        <AuthTitle>Link expired</AuthTitle>
        <p className={AUTH_BODY}>This setup link has expired. Contact us and we’ll help you finish setting up.</p>
        <AuthLinkButton href={SUPPORT_LINK}>Contact support</AuthLinkButton>
      </div>
    );
  }

  if (view === 'used') {
    return (
      <div className="text-center">
        <AuthTitle>Already set up</AuthTitle>
        <p className={AUTH_BODY}>This workspace is ready. Sign in to continue.</p>
        <AuthLinkButton href={loginHref(email)}>Go to sign in</AuthLinkButton>
      </div>
    );
  }

  if (view === 'done') {
    return (
      <div className="text-center [text-wrap:balance]">
        <AuthTile icon={CheckCircle2} tone="mint" />
        <AuthTitle>Your workspace is ready</AuthTitle>
        <p className={AUTH_BODY}>
          {email ? <>Sign in as <span className="break-all font-semibold text-site-ink">{email}</span> to get started.</> : 'Sign in with the email you used at checkout.'}
        </p>
        <AuthLinkButton href={loginHref(email)}>Go to sign in</AuthLinkButton>
        <p className="mt-4 text-[13px] text-slate-500">Taking you there in {Math.max(redirectIn, 1)} s…</p>
      </div>
    );
  }

  return (
    <>
      <div className="text-center">
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-site-mint px-2.5 text-[12px] font-medium text-emerald-900">
          <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />Payment received
        </span>
        {/* The heading may use some of the card padding, so it stays on one line where the card has its full width. */}
        <div className="mt-2.5 sm:-mx-3"><AuthTitle>Welcome to {PRODUCT.name}</AuthTitle></div>
        <p className={cn(AUTH_BODY, 'mt-2')}><span className="inline-block">Set up your workspace.</span> <span className="inline-block">It takes less than a minute.</span></p>
        <p className="mt-1 text-[13px] leading-5 text-slate-500 [text-wrap:balance]">You’ll sign in with the email you used at checkout.</p>
      </div>

      <form onSubmit={onSubmit} noValidate className="mt-5 space-y-4">
        <div className="space-y-2.5">
          <Label htmlFor="studioName" className={AUTH_LABEL}>Business name</Label>
          <div>
            <Input id="studioName" autoComplete="organization" placeholder="e.g. Northwind Café" value={name} disabled={submitting}
              onChange={(e) => { setName(e.target.value); clear('studioName'); }}
              invalid={!!nameError} aria-describedby={nameError ? 'studioName-error' : undefined} className={field(!!nameError)} />
          </div>
          {nameError && <div id="studioName-error" role="alert"><FieldError message={nameError} /></div>}
        </div>

        <div className="space-y-2.5">
          <Label htmlFor="phone" className={AUTH_LABEL}>Phone number</Label>
          <div ref={phoneRow} className="flex gap-2">
            <Combobox label="Country code" items={COUNTRY_ITEMS} value={country} onChange={(iso) => { setCountry(iso); clear('contactPhone'); }}
              searchPlaceholder="Search country or code" width={rowWidth || undefined} align="start" below
              trigger={<CountryButton country={picked} disabled={submitting} />} />
            <Input id="phone" type="tel" autoComplete="tel-national" placeholder="e.g. 8123 4567" value={phone} disabled={submitting}
              onChange={(e) => { setPhone(e.target.value); clear('contactPhone'); }}
              invalid={!!phoneError} aria-describedby={phoneError ? 'phone-error' : undefined} className={cn(field(!!phoneError), 'min-w-0 flex-1')} />
          </div>
          {phoneError && <div id="phone-error" role="alert"><FieldError message={phoneError} /></div>}
        </div>

        <PasswordField id="adminPassword" label="Password" value={password} disabled={submitting}
          onChange={(v) => { setPassword(v); clear('adminPassword'); }}
          show={showPassword} onToggle={() => setShowPassword((v) => !v)} toggleLabel="password"
          invalid={!!server.adminPassword || (attempted && !passwordRulesMet(password))} describedBy="adminPassword-rules">
          {server.adminPassword && <div role="alert"><FieldError message={server.adminPassword} /></div>}
          <PasswordRules id="adminPassword-rules" value={password} showErrors={attempted} />
        </PasswordField>

        <PasswordField id="confirmPassword" label="Confirm password" value={confirm} disabled={submitting}
          onChange={setConfirm} onBlur={() => { if (confirm) setConfirmTouched(true); }}
          show={showConfirm} onToggle={() => setShowConfirm((v) => !v)} toggleLabel="password"
          invalid={mismatch} describedBy={mismatch ? 'confirmPassword-error' : undefined}>
          {mismatch && <div id="confirmPassword-error" role="alert"><FieldError message="Passwords don’t match" /></div>}
        </PasswordField>

        {failure && (
          <p role="alert" className="rounded-xl bg-site-blush px-4 py-3 text-[14px] leading-5 text-rose-900">
            {failure === 'fallback'
              ? <>We couldn’t finish setting up your workspace. Try again, or <a href={SUPPORT_LINK} className="font-medium underline underline-offset-2">contact support</a>.</>
              : failure.text}
          </p>
        )}

        {/* Pressing it must not blur "Confirm password" first: the mismatch line would push the button away before the click lands. */}
        <Button type="submit" size="lg" className={AUTH_PRIMARY} loading={submitting} onMouseDown={(e) => e.preventDefault()}>
          {submitting ? 'Setting up…' : 'Complete setup'}
        </Button>
      </form>
    </>
  );
}
