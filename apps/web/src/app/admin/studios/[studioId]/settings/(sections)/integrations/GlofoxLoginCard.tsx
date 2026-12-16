'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, TextField } from '@/components/ui/Field';
import { toast } from '@/components/ui/toast';
import { GlofoxHiddenPanel, GlofoxReviewPanel } from './GlofoxReviewPanel';
import { disconnectGlofox, getGlofoxSync, glofoxStepUp, startGlofoxLogin, startGlofoxSync, verifyGlofoxLogin, type GlofoxResult, type GlofoxStatus, type GlofoxSyncState } from './glofoxLogin';

type Step = 'form' | 'code';

function SyncPanel({ studioId }: { studioId: string }) {
  const [st, setSt] = useState<GlofoxSyncState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    const r = await getGlofoxSync(studioId);
    if (r.ok) setSt(r);
  }, [studioId]);

  useEffect(() => { void load(); }, [load]);
  // While an import runs, check on it every few seconds.
  useEffect(() => {
    if (!st?.running) return;
    const t = setInterval(() => { void load(); }, 3000);
    return () => clearInterval(t);
  }, [st?.running, load]);

  async function syncNow() {
    setStarting(true); setErr(null);
    const r = await startGlofoxSync(studioId);
    setStarting(false);
    if (!r.ok) { setErr(r.error); return; }
    setSt((s) => (s ? { ...s, running: true } : s));
    void load();
  }

  const running = !!st?.running;
  return (
    <div className="rounded-xl border border-[var(--border-default)] p-4 text-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-[var(--text-primary)]">Leads &amp; members sync</p>
          <p className="mt-0.5 text-[var(--text-secondary)]">
            {running ? 'Syncing now…'
              : st?.lastFinishedAt ? `Last synced ${when(st.lastFinishedAt)}. Runs automatically every 15 minutes.`
              : 'Runs automatically every 15 minutes. The first sync starts right after you connect.'}
          </p>
        </div>
        <Button variant="outline" size="sm" loading={starting || running} onClick={syncNow}>Sync now</Button>
      </div>
      {st && st.lastStatus && !running && (
        <p className="mt-2 text-[var(--text-secondary)]">
          {st.created} new, {st.updated} updated, {st.unchanged} already up to date
          {st.skippedAmbiguous > 0 && <> · {st.skippedAmbiguous} skipped (could be more than one match)</>}
          {st.skippedNoContact > 0 && <> · {st.skippedNoContact} skipped (no email or phone)</>}
          . People imported from Glofox are never messaged automatically.
        </p>
      )}
      {st && (st.lastStatus === 'error' || st.lastStatus === 'partial') && !running && (
        <p role="alert" className="mt-2 text-[13px] font-medium text-red-600 dark:text-red-400">
          {st.lastStatus === 'error' ? 'The last sync failed' : 'The last sync was partial'}{st.lastError ? `: ${st.lastError}` : '.'}
        </p>
      )}
      {err && <p role="alert" className="mt-2 text-[13px] font-medium text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/**
 * Connect Glofox with the studio's own Glofox login (business name, email, password, then the code Glofox emails) instead
 * of an API key. The platform keeps the session alive on its own, so a code is only needed again if Glofox itself ends it.
 */
export function GlofoxLoginCard({ studioId, status }: { studioId: string; status: GlofoxStatus }) {
  const router = useRouter();
  const needsCode = status.connected && status.mode === 'session' && status.state === 'needs_code';
  const sessionActive = status.connected && status.mode === 'session' && status.state !== 'needs_code';
  const keyMode = status.connected && status.mode === 'api_key';

  const [step, setStep] = useState<Step>('form');
  const [showForm, setShowForm] = useState(!status.connected);
  const [business, setBusiness] = useState(status.businessName ?? '');
  const [email, setEmail] = useState(status.loginEmail ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState(false);
  const [totp, setTotp] = useState('');
  const [pending, setPending] = useState<null | (() => Promise<void>)>(null);

  // Runs an API call; if the API wants a fresh authenticator code first, asks for it and re-runs the call afterwards.
  async function run<T>(action: () => Promise<GlofoxResult<T>>, onOk: (r: GlofoxResult<T> & { ok: true }) => void) {
    setBusy(true); setError(null);
    const res = await action();
    setBusy(false);
    if (res.ok) { setStepUp(false); setPending(null); onOk(res); return; }
    if (res.code === 'step_up_required') { setStepUp(true); setPending(() => () => run(action, onOk)); return; }
    if (res.code === 'unauthorized') { router.push('/login'); return; }
    setError(res.error);
  }

  const sendCode = () => run(
    () => startGlofoxLogin(studioId, { businessName: business.trim(), email: email.trim(), password }),
    (r) => { if ((r as { connected?: boolean }).connected) { toast('Glofox connected', 'success'); router.refresh(); } else { setStep('code'); toast('Glofox says it emailed a code to that login’s inbox', 'ok'); } },
  );
  const connect = () => run(
    () => verifyGlofoxLogin(studioId, { businessName: business.trim(), email: email.trim(), password, code: code.trim() }),
    () => { toast('Glofox connected', 'success'); setCode(''); setPassword(''); setShowForm(false); router.refresh(); },
  );
  const disconnect = () => run(() => disconnectGlofox(studioId), () => { toast('Glofox disconnected', 'ok'); router.refresh(); });

  async function confirmStepUp() {
    setBusy(true); setError(null);
    const res = await glofoxStepUp(totp.trim());
    setBusy(false);
    if (!res.ok) { setError(res.error || 'That code didn’t work.'); return; }
    setTotp(''); setStepUp(false);
    await pending?.();
  }

  const title = (
    <span className="flex items-center gap-2">
      Glofox login
      {sessionActive && <Badge tone="success">Connected</Badge>}
      {needsCode && <Badge tone="warning">Needs a new code</Badge>}
      {keyMode && <Badge tone="neutral">Connected with API key</Badge>}
    </span>
  );

  return (
    <Card
      title={title}
      serifTitle
      subtitle="Connect with your Glofox login instead of an API key. We keep it signed in and pull your leads, members and bookings automatically."
    >
      <div className="space-y-4">
        {sessionActive && (
          <div className="rounded-xl border border-[var(--border-default)] p-4 text-[14px]">
            <p className="font-medium text-[var(--text-primary)]">{status.businessName} · {status.loginEmail}</p>
            <p className="mt-1 text-[var(--text-secondary)]">Session renewed automatically. Last renewed {when(status.lastRefreshedAt)}.</p>
            <div className="mt-3"><Button variant="outline" size="sm" loading={busy} onClick={disconnect}>Disconnect</Button></div>
          </div>
        )}

        {status.connected && !needsCode && <SyncPanel studioId={studioId} />}
        {status.connected && !needsCode && <GlofoxReviewPanel studioId={studioId} />}
        {status.connected && !needsCode && <GlofoxHiddenPanel studioId={studioId} />}

        {needsCode && (
          <p role="alert" className="rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-[14px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            {status.lastError || 'Glofox ended this login session. Reconnect to resume syncing.'} Syncing is paused until then.
          </p>
        )}

        {keyMode && !showForm && (
          <div className="text-[14px] text-[var(--text-secondary)]">
            This studio is connected with an API key. Connecting with a login replaces it.
            <div className="mt-3"><Button variant="outline" size="sm" onClick={() => setShowForm(true)}>Use a Glofox login instead</Button></div>
          </div>
        )}

        {(showForm || needsCode) && !sessionActive && (
          <div className="space-y-4">
            {step === 'form' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Business name" hint="Exactly as it appears on Glofox’s login page." className="sm:col-span-2">
                  {(id, d) => <TextField id={id} aria-describedby={d} fieldSize="dense" autoComplete="off" value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="e.g. BFT International" />}
                </Field>
                <Field label="Login email">
                  {(id, d) => <TextField id={id} aria-describedby={d} fieldSize="dense" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />}
                </Field>
                <Field label="Password" hint={needsCode ? 'Leave blank to use the saved password, or enter the current one if it changed.' : 'Stored encrypted. Used only to sign in to Glofox.'}>
                  {(id, d) => <TextField id={id} aria-describedby={d} fieldSize="dense" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
                </Field>
              </div>
            )}

            {step === 'code' && (
              <Field label="Code from your email" hint="Glofox emailed a 6-digit code to the login’s inbox. A code works once and expires quickly.">
                {(id, d) => <TextField id={id} aria-describedby={d} fieldSize="dense" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />}
              </Field>
            )}

            {stepUp && (
              <div className="rounded-xl border border-[var(--border-default)] p-3">
                <Field label="Confirm it’s you — your platform sign-in code" hint="This is NOT a Glofox code. Open the authenticator app you use to sign in to this platform and enter its current 6-digit code. We ask before saving any integration login.">
                  {(id, d) => <TextField id={id} aria-describedby={d} fieldSize="dense" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="Authenticator code" />}
                </Field>
                <div className="mt-2"><Button size="sm" loading={busy} onClick={confirmStepUp} disabled={totp.trim().length < 6}>Confirm</Button></div>
              </div>
            )}

            {step === 'form' && !stepUp && (
              <p className="text-[13px] text-[var(--text-secondary)]">
                Next: if this Glofox login uses a login code, Glofox emails it to that account’s inbox and you type it here. A login without a code connects straight away.
              </p>
            )}

            {error && <p role="alert" className="text-[13px] font-medium text-red-600 dark:text-red-400">{error}</p>}

            <div className="flex flex-wrap gap-2">
              {step === 'form' && (
                <Button loading={busy} onClick={sendCode} disabled={!business.trim() || !email.trim() || (!needsCode && !password)}>{needsCode ? 'Reconnect' : 'Continue'}</Button>
              )}
              {step === 'code' && (
                <>
                  <Button loading={busy} onClick={connect} disabled={code.trim().length < 4}>Connect</Button>
                  <Button variant="outline" disabled={busy} onClick={() => { setStep('form'); setCode(''); setError(null); }}>Back</Button>
                </>
              )}
              {keyMode && <Button variant="ghost" onClick={() => { setShowForm(false); setStep('form'); setError(null); }}>Cancel</Button>}
            </div>
          </div>
        )}

        {needsCode && (
          <div><Button variant="ghost" size="sm" loading={busy} onClick={disconnect}>Disconnect Glofox</Button></div>
        )}
      </div>
    </Card>
  );
}
