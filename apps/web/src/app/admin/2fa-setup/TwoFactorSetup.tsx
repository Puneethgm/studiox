'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, ArrowRight, Check, Copy, Download, Printer, ShieldCheck, User } from 'lucide-react';
import { AuthSplitLayout } from '@/components/site/AuthSplitLayout';
import { glassWhite } from '@/components/ui/glass';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { OtpInput, type OtpHandle } from './OtpInput';
import { PRODUCT } from '@/config/InfAIraSocial';

interface SetupRes { secret: string; uri: string }
interface ConfirmRes { recoveryCodes?: string[] }
type Setup = { status: 'idle' | 'loading' | 'error' } | { status: 'ready'; secret: string; account: string; issuer: string; qr: string };

// Free, no account needed; any TOTP app (Authy, 1Password, Microsoft Authenticator…) works with the QR on step 2.
const STORES = [
  { key: 'ios', name: 'App Store', note: 'iPhone and iPad', url: 'https://apps.apple.com/app/google-authenticator/id388497605' },
  { key: 'android', name: 'Google Play', note: 'Android', url: 'https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2' },
] as const;

const STEPS = ['Get the app', 'Scan the code', 'Save recovery codes'] as const;

const ink = 'inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-site-ink px-6 text-[15px] font-medium text-white transition-opacity hover:opacity-90 active:scale-[.98] disabled:pointer-events-none disabled:opacity-50';
const pill = cn(glassWhite, 'inline-flex h-10 items-center justify-center gap-2 px-4 text-[14px] font-medium');

/** "otpauth://totp/Issuer:account?secret=…&issuer=Issuer" → the account and issuer to show the user. */
function parseUri(uri: string, fallbackEmail: string) {
  try {
    const u = new URL(uri);
    const label = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
    const i = label.indexOf(':');
    return { account: (i >= 0 ? label.slice(i + 1) : label) || fallbackEmail, issuer: u.searchParams.get('issuer') || (i >= 0 ? label.slice(0, i) : '') };
  } catch { return { account: fallbackEmail, issuer: '' }; }
}

// navigator.clipboard only exists in a secure context (HTTPS or localhost); fall back to execCommand over a temporary textarea.
function copyText(text: string): boolean {
  if (navigator.clipboard?.writeText) { navigator.clipboard.writeText(text).catch(() => undefined); return true; }
  const t = document.createElement('textarea');
  t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.focus(); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  document.body.removeChild(t);
  return ok;
}

// Mandatory enrollment screen — reached only via the redirect in src/lib/auth.ts's serverFetch when the API returns
// totp_enrollment_required. The secret/QR are generated entirely client-side via the `qrcode` package; the secret
// never leaves the browser or reaches a third-party image service.
export default function TwoFactorSetup({ email, next }: { email: string; next: string }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [setup, setSetup] = useState<Setup>({ status: 'idle' });
  const [storeQr, setStoreQr] = useState<Record<string, string>>({});
  const [code, setCode] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const otp = useRef<OtpHandle>(null);
  const lastCode = useRef('');

  useEffect(() => {
    let off = false;
    void Promise.all(STORES.map(async (s) => [s.key, await QRCode.toDataURL(s.url, { width: 240, margin: 1 })] as const))
      .then((r) => { if (!off) setStoreQr(Object.fromEntries(r)); }).catch(() => undefined);
    return () => { off = true; };
  }, []);

  // The secret is created when step 2 opens (not on page load) and kept for the whole visit, so going back and forward never rolls a new key.
  const startSetup = useCallback(async () => {
    setSetup({ status: 'loading' });
    try {
      const res = await api<SetupRes>('/api/v1/auth/2fa/setup', { method: 'POST' });
      const { account, issuer } = parseUri(res.uri, email);
      const qr = await QRCode.toDataURL(res.uri, { width: 400, margin: 1 });
      setSetup({ status: 'ready', secret: res.secret, account, issuer, qr });
    } catch { setSetup({ status: 'error' }); }
  }, [email]);

  useEffect(() => { if (step === 2 && setup.status === 'idle') void startSetup(); }, [step, setup.status, startSetup]);

  // Leaving mid-way: the key would change (step 2) or the recovery codes would be lost (step 3).
  const unsafeToLeave = (step === 2 && setup.status === 'ready') || (step === 3 && !saved);
  useEffect(() => {
    if (!unsafeToLeave) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [unsafeToLeave]);

  async function confirm(value: string) {
    if (value.length !== 6 || confirming) return;
    lastCode.current = value;
    setConfirming(true); setError('');
    try {
      const res = await api<ConfirmRes>('/api/v1/auth/2fa/confirm', { method: 'POST', json: { code: value } });
      if (!res?.recoveryCodes?.length) { setError('Two-factor authentication is on, but your recovery codes didn’t load.'); setCodes([]); }
      else setCodes(res.recoveryCodes);
      setStep(3);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(status === 422 ? 'That code didn’t match. Check the app and try again.' : status === 423 ? 'Too many wrong codes. Try again in 15 minutes.' : 'Couldn’t confirm the code. Try again.');
      setCode('');
      requestAnimationFrame(() => otp.current?.focus(0));
    } finally { setConfirming(false); }
  }

  const flash = (set: (v: boolean) => void) => { set(true); setTimeout(() => set(false), 2000); };
  function copyKey() { if (setup.status === 'ready') copyText(setup.secret) ? flash(setCopiedKey) : toast('Couldn’t copy. Select and copy the key manually.', 'error'); }
  function copyAll() { if (codes && (copyText(codes.join('\n')) ? true : (toast('Couldn’t copy. Select and copy the codes manually.', 'error'), false))) flash(setCopiedCodes); }

  function downloadCodes() {
    if (!codes) return;
    const body = `${PRODUCT.name} recovery codes\nAccount: ${setup.status === 'ready' ? setup.account : email}\nEach code works once.\n\n${codes.join('\n')}\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: 'text/plain' }));
    a.download = `${PRODUCT.slug}-recovery-codes.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function printCodes() {
    if (!codes) return;
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d = f.contentDocument!;
    d.open();
    d.write(`<title>${PRODUCT.name} recovery codes</title><body style="font:16px system-ui;padding:32px"><h2>${PRODUCT.name} recovery codes</h2><p>Each code works once. Keep them somewhere safe.</p><pre style="font:18px/1.9 ui-monospace,monospace">${codes.map(esc).join('\n')}</pre></body>`);
    d.close();
    f.contentWindow!.focus(); f.contentWindow!.print();
    setTimeout(() => f.remove(), 1500);
  }

  async function signOut() {
    try { await api('/api/v1/auth/logout', { method: 'POST' }); } finally { router.push('/login'); router.refresh(); }
  }
  function finish() { router.push(next); router.refresh(); }

  const ready = setup.status === 'ready' ? setup : null;

  return (
    <AuthSplitLayout
      headline={<>Keep your account <em className="italic">safe.</em></>}
      lead="Two-factor authentication is required for admin accounts."
      topRight={<button type="button" onClick={() => void signOut()} className={cn(glassWhite, 'h-9 px-4 text-[14px] font-medium')}>Sign out</button>}
    >
      <Stepper step={step} />

      {step === 1 && (
        <div className="mt-[clamp(20px,4vh,36px)] text-center">
          <h2 className="font-display text-[30px] leading-tight tracking-[-0.02em] text-site-ink2">Get an authenticator app</h2>
          <p className="mx-auto mt-2 max-w-[40ch] text-[14px] leading-relaxed text-slate-500">Free, works on iPhone and Android. Any authenticator app works; Google Authenticator is an easy choice.</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {STORES.map(({ key, name, note, url }) => (
              <div key={key} className="flex flex-col items-center rounded-[16px] border border-slate-200 p-4">
                {storeQr[key]
                  // eslint-disable-next-line @next/next/no-img-element -- client-generated data: URL
                  ? <img src={storeQr[key]} alt={`Scan to open ${name}`} width={120} height={120} className="hidden rounded-lg sm:block" />
                  : <div className="hidden h-[120px] w-[120px] animate-pulse rounded-lg bg-slate-100 sm:block" />}
                {key === 'android' ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Get it on Google Play" className="inline-block transition-opacity hover:opacity-90 sm:mt-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/logos/google-play-badge.svg" alt="" width={148} height={44} className="h-11 w-[148px]" />
                  </a>
                ) : (
                  <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Download on the App Store" className="inline-flex h-11 w-[148px] items-center justify-center gap-2 rounded-[7px] bg-black text-white ring-1 ring-[#a6a6a6] transition-opacity hover:opacity-90 sm:mt-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/logos/app-store-icon.svg" alt="" width={26} height={26} className="h-[26px] w-[26px]" />
                    <span className="text-left leading-none"><span className="block text-[12px] tracking-wide">Download on the</span><span className="mt-0.5 block text-[17px] font-semibold tracking-[-0.01em]">App Store</span></span>
                  </a>
                )}
                <p className="mt-2 text-[12px] text-slate-500">{note}</p>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setStep(2)} className={`${ink} mt-6`}>I have an app <ArrowRight className="h-4 w-4" /></button>
        </div>
      )}

      {step === 2 && (
        <div className="mt-[clamp(16px,3vh,28px)] text-center">
          <h2 className="font-display text-[30px] leading-tight tracking-[-0.02em] text-site-ink2">Scan the code</h2>
          <p className="mt-2 text-[13px] text-slate-500">Open your authenticator app, add an account and scan this code.</p>
          {setup.status === 'error' ? (
            <div className="mt-6 rounded-[16px] border border-dashed border-slate-300 px-4 py-8">
              <p className="text-[15px] text-site-ink2">Couldn’t start the setup.</p>
              <button type="button" onClick={() => void startSetup()} className={cn(pill, 'mt-3')}>Try again</button>
            </div>
          ) : (
            <>
              <p className="mt-3 inline-flex min-h-[18px] max-w-full items-center justify-center gap-1.5 text-[12px] text-slate-500">
                <User className="h-3.5 w-3.5 shrink-0" />
                {ready ? <span className="truncate">Account: {ready.account}{ready.issuer ? ` · ${ready.issuer}` : ''}</span> : <span className="inline-block h-3 w-44 animate-pulse rounded bg-slate-100" />}
              </p>
              <div className="mx-auto mt-4 grid h-[216px] w-[216px] place-items-center rounded-[14px] border border-slate-200 bg-white">
                {ready
                  // eslint-disable-next-line @next/next/no-img-element -- client-generated data: URL
                  ? <img src={ready.qr} alt="Scan this QR code with your authenticator app" width={200} height={200} className="rounded-md" />
                  : <div className="h-[200px] w-[200px] animate-pulse rounded-md bg-slate-100" aria-busy="true" />}
              </div>
              <p className="mt-4 text-[12px] text-slate-500">Can’t scan? Enter this key instead</p>
              <div className="mt-2 flex items-center justify-center gap-2">
                <code className="flex h-10 min-w-0 items-center rounded-[10px] bg-slate-100 px-4 font-mono text-[14px] tracking-[0.06em] text-site-ink" aria-label="Setup key">{ready ? ready.secret.replace(/(.{4})/g, '$1 ').trim() : '···· ···· ···· ····'}</code>
                <button type="button" disabled={!ready} onClick={copyKey} className={cn(pill, 'h-10 px-3.5 text-[13px] disabled:opacity-50')}>{copiedKey ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copiedKey ? 'Copied' : 'Copy'}</button>
              </div>
            </>
          )}

          <form onSubmit={(e) => { e.preventDefault(); void confirm(code); }} className="mt-5 border-t border-slate-200 pt-5 text-left">
            <label className="mb-2.5 block text-[14px] text-slate-500">Enter the 6-digit code from the app</label>
            <OtpInput ref={otp} value={code} onChange={(v) => { setCode(v); setError(''); }} onComplete={(v) => void confirm(v)} disabled={confirming || !ready} invalid={!!error} />
            <p role="alert" aria-live="polite" className="mt-2 min-h-[20px] text-[13px] font-medium text-red-600">{error}</p>
            <button type="submit" disabled={code.length !== 6 || confirming || !ready} className={cn(ink, 'mt-2')}>{confirming ? 'Checking…' : 'Confirm and enable'}</button>
          </form>
          <button type="button" onClick={() => { setStep(1); setError(''); setCode(''); }} className="mt-4 inline-flex items-center gap-1.5 text-[13px] text-slate-500 underline underline-offset-4 hover:text-site-ink"><ArrowLeft className="h-3.5 w-3.5" />Back</button>
        </div>
      )}

      {step === 3 && (
        <div className="mt-[clamp(16px,3vh,28px)] text-center">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-site-mint px-3 text-[13px] text-site-ink"><ShieldCheck className="h-3.5 w-3.5" />Two-factor authentication is on</span>
          <h2 className="mt-4 font-display text-[30px] leading-tight tracking-[-0.02em] text-site-ink2">Save your recovery codes</h2>
          {codes && codes.length > 0 ? (
            <>
              <p className="mx-auto mt-2 max-w-[44ch] text-[13px] leading-relaxed text-slate-500">If you lose your phone, each of these {codes.length} codes lets you sign in once. You won’t see them again.</p>
              <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 rounded-[12px] bg-slate-100 p-4 text-left font-mono text-[14px] text-site-ink" aria-label="Recovery codes">
                {codes.map((c) => <li key={c} className="text-center">{c}</li>)}
              </ul>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={copyAll} className={pill}>{copiedCodes ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copiedCodes ? 'Copied' : 'Copy all'}</button>
                <button type="button" onClick={downloadCodes} className={pill}><Download className="h-4 w-4" />Download .txt</button>
                <button type="button" onClick={printCodes} className={pill}><Printer className="h-4 w-4" />Print</button>
              </div>
              <label className="mt-5 flex cursor-pointer items-center justify-center gap-2.5 text-[14px] text-site-ink">
                <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-[18px] w-[18px] rounded border-slate-300 accent-[#121318]" />
                I’ve saved these codes somewhere safe
              </label>
              <button type="button" onClick={finish} disabled={!saved} className={`${ink} mt-4`}>Continue</button>
            </>
          ) : (
            <div className="mt-5 rounded-[16px] border border-dashed border-slate-300 px-4 py-8">
              <p role="alert" className="text-[15px] text-site-ink2">{error || 'Your recovery codes didn’t load.'}</p>
              <button type="button" onClick={() => { setStep(2); void confirm(lastCode.current); }} className={cn(pill, 'mt-3')}>Try again</button>
            </div>
          )}
        </div>
      )}
    </AuthSplitLayout>
  );
}

function Stepper({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol className="flex items-center justify-center gap-2.5 sm:gap-3" aria-label="Progress">
      {STEPS.map((label, i) => {
        const n = i + 1, done = n < step, current = n === step;
        return (
          <li key={label} className="flex min-w-0 items-center gap-2.5 sm:gap-3" aria-current={current ? 'step' : undefined}>
            {i > 0 && <span aria-hidden className="h-px w-5 bg-slate-300 sm:w-10" />}
            <span className="flex items-center gap-2">
              <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-medium', done || current ? 'bg-site-ink text-white' : 'border border-slate-300 text-slate-500')}>
                {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}
              </span>
              <span className={cn('whitespace-nowrap text-[12px]', current ? 'font-medium text-site-ink' : 'text-slate-500', !current && 'hidden sm:inline')}>{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
