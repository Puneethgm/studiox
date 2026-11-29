'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Fingerprint, HelpCircle, Laptop, LogOut, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime, NO_DATE, relativeLong } from '@/lib/datetime';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { toast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/Tooltip';

interface Session {
  id: string;
  device: string;
  browser: string;
  ip: string;
  country: string;
  twoFaPassed: boolean;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

const LIST_URL = '/api/v1/auth/sessions';
const REFRESH_MS = 60_000;
const MIN = 60_000;
const DAY = 86_400_000;
const STALE_DAYS = 7;

/* ───────── helpers ───────── */

/** The current device first, then the rest by last activity, newest first (a bad date sorts as equal). */
function sortSessions(list: Session[]): Session[] {
  const at = (s: Session) => { const t = Date.parse(s.lastSeenAt); return Number.isNaN(t) ? 0 : t; };
  return [...list].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || at(b) - at(a));
}

const orFallback = (v: string | undefined, fallback: string) => {
  const t = (v ?? '').trim();
  return !t || t.toLowerCase() === 'unknown' ? fallback : t;
};
const deviceName = (s: Session) => orFallback(s.device, 'Unknown device');
const browserName = (s: Session) => orFallback(s.browser, 'Unknown browser');
const title = (s: Session) => `${deviceName(s)} · ${browserName(s)}`;

function DeviceIcon({ session, className }: { session: Session; className?: string }) {
  const d = deviceName(session);
  const Icon = d === 'Unknown device' ? HelpCircle : /ipad|tablet/i.test(d) ? Tablet : /mobile|android|iphone/i.test(d) ? Smartphone : Laptop;
  return <Icon className={className} strokeWidth={1.7} aria-hidden="true" />;
}

let regions: Intl.DisplayNames | undefined;
function countryName(code: string): string {
  const c = code.trim();
  if (!c) return '';
  try {
    regions ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regions.of(c.toUpperCase()) ?? c;
  } catch {
    return c;
  }
}

function lastSeenMs(s: Session): number | null {
  const t = Date.parse(s.lastSeenAt);
  return Number.isNaN(t) ? null : Date.now() - t;
}
const isStale = (s: Session) => { const ms = lastSeenMs(s); return ms !== null && ms > STALE_DAYS * DAY; };
function activityText(s: Session): string {
  const ms = lastSeenMs(s);
  if (ms === null) return `Last active ${NO_DATE}`;
  if (ms < 2 * MIN) return 'Active now';
  if (ms > STALE_DAYS * DAY) return `Not used for ${Math.floor(ms / DAY)} days`;
  return `Active ${relativeLong(s.lastSeenAt)}`;
}

/** A 401 is handled by api() (it goes to login). A pending 2FA enrolment goes to its setup page. Either way the page is leaving. */
function leavesPage(e: unknown): boolean {
  const { status, code } = (e ?? {}) as { status?: number; code?: string };
  if (status === 401) return true;
  if (status === 403 && code === 'totp_enrollment_required') {
    window.location.href = '/admin/2fa-setup';
    return true;
  }
  return false;
}

/* ───────── pieces ───────── */

// Pills: 24px tall, roomy side padding.
const PILL = 'h-6 border-transparent px-3 py-0 text-[13px] text-site-ink2 dark:text-zinc-100';
function TwoFaPill({ ok }: { ok: boolean }) {
  return ok
    ? <Badge className={cn(PILL, 'bg-site-green/45')}>2FA</Badge>
    : <Badge className={cn(PILL, 'bg-site-yellow/60')}>No 2FA</Badge>;
}
const ThisDevicePill = () => <Badge className={cn(PILL, 'bg-site-ink/[0.07] dark:bg-white/10')}>This device</Badge>;

/** "5 hours ago" with the exact date and time on hover. */
function When({ children, iso }: { children: React.ReactNode; iso: string }) {
  return <Tooltip label={formatDateTime(iso)}><span>{children}</span></Tooltip>;
}

function SessionRow({ session, busy, onOpen, onEnd }: { session: Session; busy: boolean; onOpen: () => void; onEnd: () => void }) {
  const country = countryName(session.country);
  const ago = relativeLong(session.createdAt);
  return (
    <li className={cn('relative flex min-h-[76px] items-center gap-2', 'before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-site-ink/[0.07] first:before:hidden', isStale(session) && 'bg-site-sand/55 dark:bg-white/[0.03]')}>
      {/* The row opens the details; "End" is its sibling, never inside it, so no button holds another button. */}
      <button type="button" onClick={onOpen} aria-haspopup="dialog" className="flex min-w-0 flex-1 items-center gap-3.5 rounded-[inherit] py-3.5 pl-4 text-left outline-none transition-colors hover:bg-site-ink/[0.025] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink2/30 dark:hover:bg-white/[0.03]">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-site-ink/[0.05] text-site-ink2 dark:bg-white/10 dark:text-zinc-100">
          <DeviceIcon session={session} className="h-[22px] w-[22px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <span className="text-[16px] font-medium leading-6 text-site-ink2 dark:text-zinc-100">{title(session)}</span>
            {session.isCurrent && <ThisDevicePill />}
            <TwoFaPill ok={session.twoFaPassed} />
          </span>
          <span className="mt-1.5 block text-[14px] leading-5 text-site-ink/60 dark:text-zinc-400">
            {session.ip && (
              <>
                <Tooltip label={session.ip}><span className="inline-block max-w-[18ch] truncate align-bottom">{session.ip}</span></Tooltip>
                {' · '}
              </>
            )}
            {country && `${country} · `}
            <When iso={session.lastSeenAt}>{activityText(session)}</When>
            {' · '}
            <When iso={session.createdAt}>{ago === NO_DATE ? `Signed in ${NO_DATE}` : `Signed in ${ago}`}</When>
          </span>
        </span>
      </button>
      <div className="shrink-0 pr-4">
        {!session.isCurrent && <Button variant="secondary" loading={busy} onClick={onEnd} aria-label={`End session on ${title(session)}`}>End</Button>}
      </div>
    </li>
  );
}

function SkeletonRows() {
  return (
    <ul aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <li key={i} className="flex min-h-[76px] animate-pulse items-center gap-3.5 border-t border-site-ink/[0.07] px-4 first:border-t-0">
          <span className="h-11 w-11 shrink-0 rounded-[12px] bg-site-ink/[0.06]" />
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-1/3 rounded-full bg-site-ink/[0.08]" />
            <span className="block h-3 w-3/5 rounded-full bg-site-ink/[0.05]" />
          </span>
          <span className="h-9 w-[56px] rounded-full bg-site-ink/[0.05]" />
        </li>
      ))}
    </ul>
  );
}

function Detail({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-baseline gap-3 py-2.5 sm:grid-cols-[130px_1fr]">
      <dt className="text-[13px] text-site-ink/60 dark:text-zinc-400">{label}</dt>
      <dd className={cn('min-w-0 break-words text-[14px] text-site-ink2 dark:text-zinc-100', mono && 'break-all font-mono text-[13px]')}>{children}</dd>
    </div>
  );
}

function DetailsDialog({ session, busy, onClose, onEnd }: { session: Session; busy: boolean; onClose: () => void; onEnd: () => void }) {
  const country = countryName(session.country);
  return (
    <Dialog open onClose={onClose} widthClassName="max-w-[520px]">
      <DialogHeader icon={<Fingerprint />} title="Session details" onClose={onClose} />
      <dl className="divide-y divide-site-ink/[0.07] overflow-y-auto px-6 py-2 dark:divide-zinc-800">
        <Detail label="Session ID" mono>{session.id}</Detail>
        <Detail label="Status">
          <span className="flex flex-wrap items-center gap-2">
            {session.isCurrent && <ThisDevicePill />}
            <span>{session.twoFaPassed ? '2FA verified' : 'No fresh 2FA'}</span>
          </span>
        </Detail>
        <Detail label="Device">{deviceName(session)}</Detail>
        <Detail label="Browser">{browserName(session)}</Detail>
        <Detail label="IP address">{session.ip || NO_DATE}</Detail>
        <Detail label="Country">{country || NO_DATE}</Detail>
        <Detail label="Signed in">{formatDateTime(session.createdAt)}</Detail>
        <Detail label="Last active">{formatDateTime(session.lastSeenAt)}</Detail>
      </dl>
      <div className="flex shrink-0 justify-end gap-2 border-t border-site-ink/[0.07] px-6 py-4 dark:border-zinc-800">
        {!session.isCurrent && <Button variant="danger" loading={busy} onClick={onEnd}>End this session</Button>}
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}

/* ───────── page ───────── */

export default function SessionsClient({ email }: { email?: string }) {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [ending, setEnding] = useState<ReadonlySet<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Every load takes a ticket; ending a session voids the ones still in flight, so a late answer can't bring a row back.
  const ticket = useRef(0);
  const haveData = useRef(false);

  const load = useCallback(async () => {
    const mine = ++ticket.current;
    try {
      const res = await api<unknown>(LIST_URL);
      if (mine !== ticket.current) return;
      setSessions(sortSessions(Array.isArray(res) ? (res as Session[]) : []));
      haveData.current = true;
      setLoadError(null);
      setRefreshFailed(false);
    } catch (e) {
      if (leavesPage(e) || mine !== ticket.current) return;
      if (haveData.current) setRefreshFailed(true);
      else setLoadError(e instanceof Error ? e : new Error(String(e)));
    }
  }, []);

  // Load on arrival, when the tab is shown or focused again, and every minute while it is visible.
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [load]);

  const retryFirstLoad = () => { setLoadError(null); void load(); };

  // The row is removed at once; if the call fails it comes back and a toast says so.
  const end = async (targets: Session[], call: () => Promise<unknown>, done: string, failed: string) => {
    const ids = targets.map((t) => t.id);
    ticket.current++;
    setEnding((prev) => new Set([...prev, ...ids]));
    setSessions((cur) => cur && cur.filter((s) => !ids.includes(s.id)));
    try {
      await call();
      toast(done);
    } catch (e) {
      if (leavesPage(e)) return;
      setSessions((cur) => cur && sortSessions([...cur, ...targets.filter((t) => !cur.some((s) => s.id === t.id))]));
      toast(failed, 'error');
    } finally {
      setEnding((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    }
    void load();
  };

  const endOne = async (s: Session) => {
    if (ending.has(s.id)) return;
    const ok = await confirmDialog({ title: 'End this session?', message: `${title(s)} will be signed out immediately.`, confirmLabel: 'End session', tone: 'danger', destructive: true, icon: LogOut });
    if (!ok) return;
    await end([s], () => api(`${LIST_URL}/${encodeURIComponent(s.id)}`, { method: 'DELETE' }), 'Session ended', 'Couldn’t end that session. Try again.');
  };

  const others = (sessions ?? []).filter((s) => !s.isCurrent);
  const endOthers = async () => {
    const targets = others.filter((s) => !ending.has(s.id));
    const n = targets.length;
    if (!n) return;
    const ok = await confirmDialog({
      title: n === 1 ? 'End 1 other session?' : `End ${n} other sessions?`,
      message: 'Every device except this one will be signed out.',
      confirmLabel: n === 1 ? 'End session' : `End ${n} sessions`,
      tone: 'danger', destructive: true, icon: LogOut,
    });
    if (!ok) return;
    await end(targets, () => api(`${LIST_URL}/end-others`, { method: 'POST' }), n === 1 ? 'Session ended' : `${n} sessions ended`, 'Couldn’t end other sessions. Try again.');
  };

  // The details close if their session goes away (ended here or elsewhere).
  const selected = sessions?.find((s) => s.id === selectedId) ?? null;
  useEffect(() => { if (selectedId && sessions && !selected) setSelectedId(null); }, [selectedId, sessions, selected]);

  const n = sessions?.length ?? 0;
  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5 pt-3 xl:space-y-7 xl:pt-8">
      {sessions && n > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 xl:relative">
            <p className="text-[16px] leading-6 text-site-ink2 dark:text-zinc-100">{n === 1 ? 'You’re only signed in on this device.' : `You’re signed in on ${n} devices.`}</p>
            {email && <p className="mt-0.5 text-[13px] leading-5 text-site-ink/55 dark:text-zinc-400  xl:absolute xl:left-0 xl:top-full xl:mt-1 xl:whitespace-nowrap">Signed in as {email}</p>}
          </div>
          {others.length > 0 && (
            <Button variant="secondary" leftIcon={<LogOut className="h-4 w-4" />} loading={others.some((s) => ending.has(s.id))} onClick={endOthers}>
              {others.length === 1 ? 'End 1 other session' : `End ${others.length} other sessions`}
            </Button>
          )}
        </div>
      )}

      {refreshFailed && (
        <p role="status" className="flex items-center gap-2 text-[12px] text-site-ink/60">
          Couldn’t refresh.
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 font-medium text-site-ink2 underline underline-offset-2">
            <RefreshCw className="h-3 w-3" aria-hidden="true" /> Try again
          </button>
        </p>
      )}

      <Card noPadding className="overflow-hidden rounded-[20px]">
        {loadError ? (
          <ErrorState compact title="Couldn’t load your sessions" error={loadError} onRetry={retryFirstLoad} />
        ) : !sessions ? (
          <SkeletonRows />
        ) : n === 0 ? (
          <EmptyState icon={<Laptop />} title="No active sessions found." action={<Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => void load()}>Refresh</Button>} />
        ) : (
          <ul>
            {sessions.map((s) => (
              <SessionRow key={s.id} session={s} busy={ending.has(s.id)} onOpen={() => setSelectedId(s.id)} onEnd={() => void endOne(s)} />
            ))}
          </ul>
        )}
      </Card>

      {sessions && n > 0 && <p className="text-[13px] leading-5 text-site-ink/55 dark:text-zinc-400">Ending a session signs that device out immediately. To sign out on this device, use the account menu.</p>}

      {selected && <DetailsDialog session={selected} busy={ending.has(selected.id)} onClose={() => setSelectedId(null)} onEnd={() => void endOne(selected)} />}
    </div>
  );
}
