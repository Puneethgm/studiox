'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, Check, Cloud, CornerDownLeft, Eye, ImageUp, Info, LogOut, Plus, X } from 'lucide-react';
import { HeaderActions } from '@/components/HeaderActions';
import { PaperHills } from '@/components/site/Sky';
import { Field, SwitchRow, TextField } from '@/components/ui/Field';
import { WorkflowStepper } from '@/components/ui/WorkflowStepper';
import { StackedSteps } from '@/components/ui/StackedSteps';
import { LivePreviewStage, type PreviewMode } from '@/components/ui/LivePreviewStage';
import { LaunchReadiness } from '@/components/ui/LaunchReadiness';
import { CountryCombobox, countryByIso, defaultCountryIso, flagOf } from '@/components/ui/CountryCombobox';
import { LogoDropzone } from '@/components/ui/LogoDropzone';
import { SuccessSheet, type SuccessStep } from '@/components/ui/SuccessSheet';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CampaignPageView } from '@/app/l/[studioSlug]/[campaignSlug]/view';
import { LeadForm } from '@/app/l/[studioSlug]/[campaignSlug]/form';
import { ApiError, api, readCSRFCookie } from '@/lib/api';
import { brandInitials, pickInk } from '@/lib/color';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { clearDraft, loadDraft, onSessionExpiring, saveDraft } from '@/lib/sessionGuard';
import type { Studio } from '@/lib/types';

import { EMPTY, HEX_RE, SLUG_RE, STEP_FIELDS, slugify, suggest, validate, type Draft, type Errors, type FieldKey } from './model';
import { PRODUCT } from '@/config/InfAIraSocial';

const STEPS = ['Identity', 'Look & feel', 'First admin', 'Review'];
const SWATCHES = ['#E07A5F', '#121318', '#9BD8A9', '#1F3A5F', '#7A4E6E', '#E2A33B', '#F07B78', '#2A9D8F'];
const DRAFT_KEY = 'studiox:new-business'; // sessionStorage (autosave) and the sessionGuard rescue key
const PREVIEW_PLANS = ['Booking', 'Pricing question', 'Something else'];

const fullPhone = (d: Draft) => {
  const digits = d.phone.replace(/\D/g, '');
  return digits ? `${countryByIso(d.country).dial}${digits}` : '';
};
const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/\s*$/, '').replace(/([^.!?])$/, '$1.') : s);

async function uploadLogo(studioId: string, file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file); // the backend reads r.FormFile("file")
  const token = readCSRFCookie();
  const res = await fetch(`/api/v1/studios/${studioId}/social-posts/upload-image`, {
    method: 'POST',
    body: form,
    credentials: 'include',
    headers: token ? { 'X-CSRF-Token': token } : undefined,
  });
  const body = (await res.json().catch(() => null)) as { mediaUrl?: string; error?: string } | null;
  if (!res.ok || !body?.mediaUrl) throw new Error(sentence(body?.error ?? 'The upload failed'));
  return body.mediaUrl;
}

/** Same endpoint business Settings saves through (PATCH /api/v1/me/studios/{id}). */
async function patchBusiness(id: string, data: { logoUrl?: string; managedBy1Hero?: boolean }) {
  await api(`/api/v1/me/studios/${id}`, { method: 'PATCH', json: data });
}

function timeAgo(t: number, now: number) {
  const s = Math.round((now - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function NewBusinessClient() {
  const router = useRouter();
  const [d, setD] = useState<Draft>(EMPTY);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoSrc, setLogoSrc] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string>();
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [attempted, setAttempted] = useState<boolean[]>([false, false, false, false]);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [taken, setTaken] = useState<Set<string> | null>(null);
  const [restored, setRestored] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [previewMode, setPreviewMode] = useState<PreviewMode>('page');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [created, setCreated] = useState<{ id: string; slug: string; name: string } | null>(null);
  const [followUps, setFollowUps] = useState<SuccessStep[]>([]);
  const createdRef = useRef(false);

  const set = useCallback(<K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    if (k in serverErrors) setServerErrors((e) => ({ ...e, [k]: undefined }));
  }, [serverErrors]);

  // Restore a draft (this tab's autosave, else the session-expiry rescue), and default the country to the locale.
  useEffect(() => {
    let saved: { draft: Draft; step: number; reached: number } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null'); } catch { /* ignore */ }
    saved ??= loadDraft<{ draft: Draft; step: number; reached: number }>(DRAFT_KEY);
    clearDraft(DRAFT_KEY);
    if (saved?.draft) {
      setD({ ...EMPTY, ...saved.draft });
      setStep(Math.min(saved.step ?? 0, 3));
      setReached(Math.min(saved.reached ?? 0, 3));
    } else {
      setD((p) => ({ ...p, country: defaultCountryIso() }));
    }
    setRestored(true);
  }, []);

  // Every address in use, for the live "Available / Taken" check (no availability endpoint; a 409 on create is the backstop).
  useEffect(() => {
    api<{ studios: Studio[] }>('/api/v1/admin/studios')
      .then((r) => setTaken(new Set((r.studios ?? []).map((s) => s.slug))))
      .catch(() => setTaken(new Set()));
  }, []);

  useEffect(() => {
    if (!logoFile) { setLogoSrc(null); return; }
    const u = URL.createObjectURL(logoFile);
    setLogoSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [logoFile]);

  const dirty = restored && !created && JSON.stringify(d) !== JSON.stringify({ ...EMPTY, country: d.country });

  // Autosave (debounced) to this tab's sessionStorage.
  useEffect(() => {
    if (!restored || created) return;
    if (!dirty) { sessionStorage.removeItem(DRAFT_KEY); setSavedAt(null); return; }
    const t = setTimeout(() => {
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ draft: d, step, reached })); setSavedAt(Date.now()); } catch { /* quota */ }
    }, 600);
    return () => clearTimeout(t);
  }, [d, step, reached, restored, dirty, created]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  // Session about to expire: stash the draft so it comes back after logging in again.
  const latest = useRef({ d, step, reached });
  latest.current = { d, step, reached };
  useEffect(() => onSessionExpiring(() => {
    if (!createdRef.current) saveDraft(DRAFT_KEY, { draft: latest.current.d, step: latest.current.step, reached: latest.current.reached });
  }), []);

  // Leaving with unsaved input: browser warning, and a confirm on in-app links.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank') return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      void confirmDialog({
        title: 'Leave without creating this business?',
        message: 'Your draft stays saved in this tab, so you can come back and continue later.',
        confirmLabel: 'Leave',
        cancelLabel: 'Keep editing',
        tone: 'danger',
        icon: LogOut,
        confirmIcon: <LogOut className="h-[18px] w-[18px]" />,
      }).then((ok) => { if (ok) router.push(url.pathname + url.search + url.hash); });
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, router]);

  // ── Validation ──
  const takenSet = useMemo(() => taken ?? new Set<string>(), [taken]);
  const errors = useMemo(() => ({ ...validate(d, takenSet), ...(logoError ? { logoUrl: logoError } : {}) }), [d, takenSet, logoError]);
  const shown = (k: FieldKey): string | undefined => serverErrors[k] ?? (touched[k] || attempted[STEP_FIELDS.findIndex((f) => f.includes(k))] ? errors[k] : undefined);
  const stepValid = (i: number) => STEP_FIELDS[i]!.every((k) => !errors[k]);
  const allValid = STEP_FIELDS.every((_, i) => stepValid(i));
  const blur = (k: FieldKey) => () => setTouched((t) => ({ ...t, [k]: true }));

  const slugState: 'idle' | 'checking' | 'available' | 'taken' | 'invalid' =
    !d.slug ? 'idle' : !SLUG_RE.test(d.slug) ? 'invalid' : taken === null ? 'checking' : taken.has(d.slug) || serverErrors.slug ? 'taken' : 'available';
  const suggestions = slugState === 'taken' ? suggest(d.slug, takenSet) : [];

  function goTo(i: number) {
    setStep(i);
    setReached((r) => Math.max(r, i));
  }
  function next(e?: FormEvent) {
    e?.preventDefault();
    if (step === 3) { void create(); return; }
    setAttempted((a) => a.map((v, i) => (i === step ? true : v)));
    if (!stepValid(step)) return;
    goTo(step + 1);
  }

  // ⌘/Ctrl+Enter on Review creates the business.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (step === 3 && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void create(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── Create + follow-ups ──
  function patchStep(key: string, patch: Partial<SuccessStep>) {
    setFollowUps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  }
  async function runStep(key: string, fn: () => Promise<void>) {
    patchStep(key, { status: 'running', error: undefined });
    try {
      await fn();
      patchStep(key, { status: 'done' });
    } catch (err) {
      patchStep(key, { status: 'failed', error: err instanceof Error ? sentence(err.message) : "That didn't go through.", onRetry: () => void runStep(key, fn) });
    }
  }

  async function create() {
    if (submitting || created) return;
    if (!allValid) {
      setAttempted([true, true, true, true]);
      const first = STEP_FIELDS.findIndex((_, i) => !stepValid(i));
      if (first >= 0) goTo(first);
      return;
    }
    setSubmitting(true);
    setFormError(undefined);
    setServerErrors({});
    try {
      const res = await api<{ studio: Studio; adminId: string }>('/api/v1/admin/studios', {
        method: 'POST',
        json: {
          name: d.name.trim(), slug: d.slug, brandColor: d.brandColor, logoUrl: d.logoUrl, contactEmail: d.contactEmail.trim(),
          contactPhone: fullPhone(d), adminEmail: d.adminEmail.trim(), socialPlannerEnabled: d.socialPlanner,
        },
      });
      const biz = { id: res.studio.id, slug: res.studio.slug || d.slug, name: res.studio.name || d.name.trim() };
      createdRef.current = true;
      setCreated(biz);
      sessionStorage.removeItem(DRAFT_KEY);
      clearDraft(DRAFT_KEY);

      const steps: { key: string; label: string; run?: () => Promise<void> }[] = [
        { key: 'created', label: 'Business created' },
        // ponytail: reflects the create response (the backend sends the invite); there's no delivery receipt to check.
        { key: 'email', label: `Welcome email sent to ${d.adminEmail.trim()}` },
      ];
      if (logoFile) {
        steps.push({
          key: 'logo', label: 'Logo uploaded',
          run: async () => {
            const mediaUrl = await uploadLogo(biz.id, logoFile);
            await patchBusiness(biz.id, { logoUrl: mediaUrl });
          },
        });
      } else if (d.logoUrl) {
        steps.push({ key: 'logo', label: 'Logo added' });
      }
      steps.push({
        key: 'managed', label: `Managed by ${PRODUCT.name} ${d.managed ? 'on' : 'off'}`,
        run: () => patchBusiness(biz.id, { managedBy1Hero: d.managed }),
      });
      steps.push({
        key: 'ai', label: `AI replies ${d.aiReplies ? 'on' : 'off'}`,
        run: async () => { await api(`/api/v1/admin/studios/${biz.id}/ai-access`, { method: 'PATCH', json: { enabled: d.aiReplies } }); },
      });
      setFollowUps(steps.map((s) => ({ key: s.key, label: s.label, status: s.run ? 'running' : 'done' })));
      // In sequence; a failure never undoes the create — it shows on the sheet with "Retry".
      for (const s of steps) if (s.run) await runStep(s.key, s.run);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        const det = { ...(err.details ?? {}) } as Record<string, string>;
        if (det.contactPhone) { det.phone = det.contactPhone; delete det.contactPhone; }
        if (err.status === 409 && !Object.keys(det).length) {
          if (/email/i.test(err.message)) det.adminEmail = sentence(err.message);
          else det.slug = 'That address is taken.';
        }
        const fieldErrs = Object.fromEntries(Object.entries(det).filter(([k]) => STEP_FIELDS.flat().includes(k as FieldKey)).map(([k, v]) => [k, sentence(v)])) as Errors;
        if (Object.keys(fieldErrs).length) {
          setServerErrors(fieldErrs);
          const first = STEP_FIELDS.findIndex((f) => f.some((k) => fieldErrs[k]));
          if (first >= 0) setStep(first);
        } else {
          setFormError(err.message && !/^HTTP \d+$/.test(err.message) ? sentence(err.message) : "Couldn't create the business. Try again.");
        }
      } else {
        setFormError("Couldn't reach the server. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    sessionStorage.removeItem(DRAFT_KEY);
    createdRef.current = false;
    setCreated(null);
    setFollowUps([]);
    setD({ ...EMPTY, country: d.country });
    setLogoFile(null);
    setLogoError(undefined);
    setStep(0);
    setReached(0);
    setTouched({});
    setAttempted([false, false, false, false]);
    setServerErrors({});
    setFormError(undefined);
    setTaken(null);
    api<{ studios: Studio[] }>('/api/v1/admin/studios').then((r) => setTaken(new Set((r.studios ?? []).map((s) => s.slug)))).catch(() => setTaken(new Set()));
  }

  // ── Derived display ──
  const displayName = d.name.trim() || 'Your business';
  const initials = d.name.trim() ? brandInitials(d.name) : '';
  const brand = HEX_RE.test(d.brandColor) ? d.brandColor : '#121318';
  const previewLogo = logoSrc ?? (d.logoUrl && !errors.logoUrl ? d.logoUrl : null);
  const contactDone = (!!d.contactEmail && !errors.contactEmail) || (!!d.phone && !errors.phone);
  const readiness = [
    { label: 'Name', done: !!d.name.trim() },
    { label: 'Web address', done: slugState === 'available' }, // "Available" already shows in the field and on the preview
    { label: 'Brand colour', done: !errors.brandColor && (d.brandColor.toLowerCase() !== EMPTY.brandColor.toLowerCase() || reached > 1) },
    { label: 'Logo', done: !!previewLogo },
    { label: 'Contact', done: contactDone },
    { label: 'First admin', done: !!d.adminEmail && !errors.adminEmail },
  ];
  const url = `${PRODUCT.domain}/l/${d.slug || 'your-business'}`;

  const stage = (
    <LivePreviewStage
      url={url}
      mode={previewMode}
      onModeChange={setPreviewMode}
      chip={slugState === 'available' ? <StatusChip ok>Address available</StatusChip> : slugState === 'taken' ? <StatusChip>Address taken</StatusChip> : null}
      aside={<LaunchReadiness items={readiness} />}
    >
      <PreviewPage mode={previewMode} brand={brand} name={displayName} logo={previewLogo} />
    </LivePreviewStage>
  );

  const country = countryByIso(d.country);
  const summaries: ReactNode[] = [
    <>
      <b className="font-semibold">{displayName}</b>
      <Dot />{url}
      {d.contactEmail && <><Dot />{d.contactEmail}</>}
      {d.phone && <><Dot />{flagOf(country.iso)} {country.dial} {d.phone}</>}
    </>,
    <>
      <span className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: brand }} />
      <span className="font-mono">{d.brandColor.toUpperCase()}</span>
      <Dot />{previewLogo ? 'Logo added' : 'No logo yet'}
    </>,
    <>
      <b className="font-semibold">{d.adminEmail}</b>
      <Dot />Social planner {d.socialPlanner ? 'on' : 'off'}<Dot />Managed {d.managed ? 'on' : 'off'}<Dot />AI replies {d.aiReplies ? 'on' : 'off'}
    </>,
  ];

  return (
    <div className="mx-auto w-full max-w-[1260px] overflow-x-clip">
      <HeaderActions>
        {savedAt && (
          <span className="hidden items-center gap-1.5 whitespace-nowrap text-[14px] text-[var(--text-secondary)] xl:inline-flex" aria-live="polite">
            <Cloud className="h-4 w-4" strokeWidth={1.8} /> Draft saved · {timeAgo(savedAt, now)}
          </span>
        )}
        <Button variant="glass" onClick={() => router.push('/admin/studios')} className="hidden sm:inline-flex">
          Cancel
        </Button>
        <Button
          onClick={() => void create()}
          disabled={!allValid || submitting || !!created}
          title={allValid ? undefined : 'Fill in the required fields first'}
          leftIcon={<Plus className="h-4 w-4" />}
        >
          <span className="hidden sm:inline">{submitting ? 'Creating…' : 'Create business'}</span>
          <span className="sm:hidden">Create</span>
        </Button>
      </HeaderActions>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,600px)_minmax(0,1fr)] xl:gap-8">
        {/* ── Form column ── */}
        <div className="mx-auto w-full min-w-0 max-w-[720px] xl:max-w-none">
          <Card noPadding className="rounded-[20px] px-4 pb-4 pt-5 sm:px-6">
            <WorkflowStepper steps={STEPS} current={step} reached={reached} onSelect={goTo} />
          </Card>

          <Button variant="glass" onClick={() => setSheetOpen(true)} leftIcon={<Eye className="h-4 w-4" />} className="mt-4 xl:hidden">
            Preview
          </Button>

          <StackedSteps stepKey={step} behind={3 - step} className="mt-6">
            <form onSubmit={next} noValidate>
              {step > 0 && (
                <div className="mb-6 space-y-2">
                  {summaries.slice(0, step).map((s, i) => (
                    <div key={i} className="flex items-center gap-2.5 rounded-[14px] bg-site-mint/45 px-3.5 py-2.5 text-[14px] text-site-ink2 dark:bg-emerald-500/10 dark:text-zinc-100">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Check className="h-3 w-3" strokeWidth={3} /></span>
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 [&>*]:min-w-0">{s}</span>
                      <Button variant="ghost" size="sm" onClick={() => setStep(i)} className="-my-1.5 -mr-2 shrink-0">Edit</Button>
                    </div>
                  ))}
                </div>
              )}

              <span className="inline-flex rounded-full bg-site-lavender/50 px-3 py-1 text-[14px] font-medium text-site-ink2">Step {step + 1} of 4</span>
              <StepHeading step={step} />

              <div className="mt-7 space-y-5">
                {step === 0 && (
                  <>
                    <Field label="Business name" error={shown('name')}>
                      {(id, desc) => (
                        <TextField
                          id={id} aria-describedby={desc} autoFocus placeholder="Harbour Café" autoComplete="organization"
                          value={d.name} invalid={!!shown('name')} onBlur={blur('name')}
                          onChange={(e) => {
                            const name = e.target.value;
                            setD((p) => ({ ...p, name, slug: p.slugEdited ? p.slug : slugify(name) }));
                            setServerErrors((x) => ({ ...x, name: undefined, slug: x.slug && !d.slugEdited ? undefined : x.slug }));
                          }}
                        />
                      )}
                    </Field>
                    <Field
                      label="Web address"
                      error={shown('slug') ?? (slugState === 'taken' ? 'That address is taken.' : undefined)}
                      hint="Every campaign page and form for this business lives here."
                    >
                      {(id, desc) => (
                        <>
                          <TextField
                            id={id} aria-describedby={desc} placeholder="harbour-cafe" autoCapitalize="none" spellCheck={false}
                            value={d.slug} invalid={!!shown('slug') || slugState === 'taken'} onBlur={blur('slug')}
                            onChange={(e) => { setD((p) => ({ ...p, slug: e.target.value.toLowerCase().replace(/\s+/g, '-'), slugEdited: true })); setServerErrors((x) => ({ ...x, slug: undefined })); }}
                            prefix={<span className="ml-1.5 shrink-0 rounded-lg bg-[var(--bg-page)] px-2 py-1 text-[14px] text-[var(--text-secondary)] dark:bg-white/5">{PRODUCT.domain}/l/</span>}
                            suffix={<SlugBadge state={slugState} />}
                          />
                          {suggestions.length > 0 && (
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-[14px] text-[var(--text-secondary)]">
                              Try
                              {suggestions.map((s) => (
                                <Button key={s} variant="secondary" size="sm" className="font-mono" onClick={() => { setD((p) => ({ ...p, slug: s, slugEdited: true })); setServerErrors((x) => ({ ...x, slug: undefined })); }}>
                                  {s}
                                </Button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </Field>
                    <div className="grid gap-5 sm:grid-cols-2">
                      <Field label="Contact email" optional error={shown('contactEmail')}>
                        {(id, desc) => (
                          <TextField id={id} aria-describedby={desc} type="email" inputMode="email" placeholder="hello@business.com" autoComplete="email"
                            value={d.contactEmail} invalid={!!shown('contactEmail')} onBlur={blur('contactEmail')} onChange={(e) => set('contactEmail', e.target.value.trim())} />
                        )}
                      </Field>
                      <Field label="Contact phone" optional error={shown('phone')}>
                        {(id, desc) => (
                          <div className="flex gap-2">
                            <CountryCombobox value={d.country} onChange={(iso) => set('country', iso)} />
                            <TextField id={id} aria-describedby={desc} shellClassName="min-w-0 flex-1" type="tel" inputMode="tel" placeholder="8123 4567" autoComplete="tel-national"
                              value={d.phone} invalid={!!shown('phone')} onBlur={blur('phone')} onChange={(e) => set('phone', e.target.value)} />
                          </div>
                        )}
                      </Field>
                    </div>
                  </>
                )}

                {step === 1 && (
                  <>
                    <Field label={<span className="font-display text-[22px] font-normal tracking-[-0.01em]">Brand colour</span>} error={shown('brandColor')}>
                      {(id, desc) => (
                        <div className="flex flex-wrap items-center gap-2.5">
                          {SWATCHES.map((c) => {
                            const on = d.brandColor.toLowerCase() === c.toLowerCase();
                            return (
                              <button key={c} type="button" onClick={() => set('brandColor', c)} aria-label={`Brand colour ${c}`} aria-pressed={on}
                                className={cn('grid h-10 w-10 place-items-center rounded-full transition active:scale-[.94]', on ? 'ring-2 ring-site-ink2 ring-offset-2' : 'ring-1 ring-black/10 hover:scale-105')}
                                style={{ background: c }}>
                                {on && <Check className="h-4 w-4" style={{ color: pickInk(c) }} strokeWidth={3} />}
                              </button>
                            );
                          })}
                          <TextField id={id} aria-describedby={desc} aria-label="Hex colour" shellClassName="w-[124px]" className="font-mono uppercase" maxLength={7}
                            value={d.brandColor} invalid={!!shown('brandColor')} onBlur={blur('brandColor')}
                            onChange={(e) => { const v = e.target.value.trim(); set('brandColor', v.startsWith('#') ? v : `#${v}`); }} />
                        </div>
                      )}
                    </Field>
                    <div>
                      <h4 className="mb-3 font-display text-[22px] font-normal tracking-[-0.01em] text-[var(--text-primary)]">Logo</h4>
                      <LogoDropzone
                        file={logoFile}
                        url={d.logoUrl}
                        onFile={setLogoFile}
                        onUrl={(u) => set('logoUrl', u)}
                        error={logoError ?? shown('logoUrl')}
                        onError={setLogoError}
                        fallback={
                          <span className="grid h-[104px] w-[104px] place-items-center rounded-full font-display text-[34px] transition-colors duration-300" style={{ background: brand, color: pickInk(brand) }}>
                            {initials || <ImageUp className="h-7 w-7" strokeWidth={1.6} />}
                          </span>
                        }
                      />
                    </div>
                  </>
                )}

                {step === 2 && (
                  <>
                    <Field label="Admin email" error={shown('adminEmail')}
                      hint="They'll get a welcome email with everything they need to sign in and choose their own password.">
                      {(id, desc) => (
                        <TextField id={id} aria-describedby={desc} autoFocus type="email" inputMode="email" placeholder="admin@business.com" autoComplete="off"
                          value={d.adminEmail} invalid={!!shown('adminEmail')} onBlur={blur('adminEmail')} onChange={(e) => set('adminEmail', e.target.value.trim())} />
                      )}
                    </Field>
                    <div className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
                      <SwitchRow title="Social planner" description="Give this business access to social post scheduling and AI writing." checked={d.socialPlanner} onChange={(v) => set('socialPlanner', v)} />
                      <SwitchRow title={`Managed by ${PRODUCT.name}`} description="Lets the platform team open and manage this business from Businesses." checked={d.managed} onChange={(v) => set('managed', v)} />
                      <SwitchRow title="AI replies" description="Agents answer customers automatically. You can pause them any time." checked={d.aiReplies} onChange={(v) => set('aiReplies', v)} />
                    </div>
                    <p className="flex items-start gap-2 rounded-[14px] bg-[var(--bg-page)] px-3.5 py-3 text-[14px] text-[var(--text-secondary)] dark:bg-white/5">
                      <Info className="mt-px h-4 w-4 shrink-0" strokeWidth={1.8} />
                      Plan: set when the business subscribes. Until then it shows as Trial Pass.
                    </p>
                  </>
                )}

                {step === 3 && (
                  <dl className="divide-y divide-[var(--border-default)] rounded-[16px] border border-[var(--border-default)]">
                    {[
                      [0, 'Business name', displayName],
                      [0, 'Web address', url],
                      [0, 'Contact email', d.contactEmail || '—'],
                      [0, 'Contact phone', d.phone ? `${flagOf(country.iso)} ${country.dial} ${d.phone}` : '—'],
                      [1, 'Brand colour', <span key="c" className="inline-flex items-center gap-2"><span className="h-4 w-4 rounded-full ring-1 ring-black/10" style={{ background: brand }} /><span className="font-mono">{d.brandColor.toUpperCase()}</span></span>],
                      [1, 'Logo', previewLogo ? (logoFile ? logoFile.name : d.logoUrl) : '—'],
                      [2, 'First admin', d.adminEmail],
                      [2, 'Social planner', d.socialPlanner ? 'On' : 'Off'],
                      [2, `Managed by ${PRODUCT.name}`, d.managed ? 'On' : 'Off'],
                      [2, 'AI replies', d.aiReplies ? 'On' : 'Off'],
                    ].map(([s, k, v]) => (
                      <div key={k as string} className="flex items-center gap-3 px-4 py-2.5 text-[15px]">
                        <dt className="w-[42%] shrink-0 text-[var(--text-secondary)]">{k as string}</dt>
                        <dd className="min-w-0 flex-1 truncate text-[var(--text-primary)]">{v as ReactNode}</dd>
                        <Button variant="ghost" size="sm" onClick={() => setStep(s as number)} className="-my-1.5 -mr-2 shrink-0">Edit</Button>
                      </div>
                    ))}
                  </dl>
                )}
              </div>

              {formError && <p role="alert" className="mt-5 rounded-[12px] bg-red-50 px-3.5 py-2.5 text-[14px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">{formError}</p>}

              <div className="mt-8 flex items-center justify-between gap-3">
                {step > 0 ? (
                  <Button variant="glass" size="lg" onClick={() => setStep(step - 1)}>
                    Back
                  </Button>
                ) : <span />}
                <div className="flex items-center gap-2">
                  {step === 3 && (
                    <Button variant="glass" size="lg" onClick={() => setSheetOpen(true)} leftIcon={<Eye className="h-4 w-4" />}>
                      Full preview
                    </Button>
                  )}
                  <Button
                    type="submit"
                    size="lg"
                    disabled={submitting}
                    className="pr-2"
                    rightIcon={
                      <span className="flex items-center gap-2">
                        {step < 3 && <ArrowRight className="h-4 w-4" />}
                        <kbd className="grid h-7 min-w-7 place-items-center rounded-full bg-white/15 px-1.5 font-sans text-[13px]">
                          {step === 3 ? '⌘↵' : <CornerDownLeft className="h-3.5 w-3.5" />}
                        </kbd>
                      </span>
                    }
                  >
                    {step === 3 ? (submitting ? 'Creating…' : 'Create business') : 'Continue'}
                  </Button>
                </div>
              </div>
            </form>
          </StackedSteps>
        </div>

        {/* ── Live preview column (desktop) ── */}
        <div className="hidden min-w-0 xl:sticky xl:top-0 xl:block">{stage}</div>
      </div>

      {/* Paper hills and a leaf sprig along the bottom of the page (concept image). */}
      <div aria-hidden className="pointer-events-none relative mt-10 h-[110px]">
        <PaperHills className="h-[110px]" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/leaves-soft.webp" alt="" className="absolute bottom-6 left-2 w-[130px] -rotate-[14deg] opacity-90" />
      </div>

      {/* Preview sheet: below 1280px, and "Full preview" on Review */}
      <Dialog open={sheetOpen} onClose={() => setSheetOpen(false)} widthClassName="max-w-[680px]">
        <DialogHeader title="Preview" onClose={() => setSheetOpen(false)} />
        <div className="min-h-0 flex-1 overflow-y-auto p-2">{stage}</div>
      </Dialog>

      <SuccessSheet
        open={!!created}
        name={created?.name ?? displayName}
        brandColor={brand}
        logo={previewLogo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={previewLogo} alt="" className="h-full w-full object-cover" />
          : initials || '··'}
        steps={followUps}
        onOpen={() => created && router.push(`/admin/studios/${created.id}`)}
        onAddAnother={reset}
      />
    </div>
  );
}

// ── Small pieces ──────────────────────────────────────────────────────────────

const HEADINGS: [string, string, string][] = [
  ['Name the new ', 'business.', 'Customers see this name on its campaign pages, forms and messages.'],
  ['Make it look like ', 'theirs.', 'Customers see this on every campaign page and form.'],
  ['Who runs it ', 'day to day?', 'The first admin signs in and invites the rest of the team.'],
  ['Ready to ', 'open?', 'Check everything once. All of it can be changed later in Settings.'],
];
function StepHeading({ step }: { step: number }) {
  const [a, em, lead] = HEADINGS[step]!;
  return (
    <>
      <h2 className="mt-4 font-display text-[30px] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--text-primary)]">
        {a}<em className="italic text-site-pulse">{em}</em>
      </h2>
      <p className="mt-2 text-[15px] text-[var(--text-secondary)]">{lead}</p>
    </>
  );
}

const Dot = () => <span aria-hidden className="text-[var(--text-secondary)]">·</span>;

function SlugBadge({ state }: { state: 'idle' | 'checking' | 'available' | 'taken' | 'invalid' }) {
  if (state === 'available') return <Badge tone="success" className="mr-2 shrink-0"><Check className="h-3 w-3" strokeWidth={3} />Available</Badge>;
  if (state === 'taken') return <Badge tone="danger" className="mr-2 shrink-0">Taken</Badge>;
  if (state === 'checking') return <span className="mr-3 shrink-0 text-[13px] text-[var(--text-secondary)]">Checking…</span>;
  return null;
}

function StatusChip({ ok, children }: { ok?: boolean; children: ReactNode }) {
  return (
    <span className="site-glass inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-[14px] font-medium text-site-ink2">
      <span className={cn('grid h-5 w-5 place-items-center rounded-full text-white', ok ? 'bg-emerald-600' : 'bg-red-500')}>
        {ok ? <Check className="h-3 w-3" strokeWidth={3} /> : <X className="h-3 w-3" strokeWidth={3} />}
      </span>
      {children}
    </span>
  );
}

/** The real public campaign page (spec 44) at window scale, driven by the form. Not interactive. */
function PreviewPage({ mode, brand, name, logo }: { mode: PreviewMode; brand: string; name: string; logo: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.7);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // The page is a 576px column plus 32px gutters; scale it to the window width.
    const ro = new ResizeObserver(([e]) => e && setZoom(Math.min(1, e.contentRect.width / 640)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} inert aria-hidden className="select-none">
      <div style={{ zoom }}>
        <CampaignPageView
          preview
          only={mode === 'form' ? 'form' : 'page'}
          brand={brand}
          name={name}
          logoUrl={logo}
          campaignName="Welcome offer"
          description="Leave your details and we'll get back to you shortly."
          form={<LeadForm preview studioSlug="preview" campaignSlug="welcome-offer" options={PREVIEW_PLANS} brandColor={brand} businessName={name} />}
        />
      </div>
    </div>
  );
}

