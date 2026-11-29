'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Eye, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import type { Campaign } from '@/lib/types';
import { FieldError, LinkField, hintCls, labelCls } from '../formFields';
import { PlanChips } from './PlanChips';
import { SLUG_TAKEN, addPlans, bannerText, campaignSlug, clientErrors, firstError, serverErrors, typingSlug, type Errors, type Field } from './data';
import { askToDiscard, useDiscardGuard } from './useDiscardGuard';

// Whether POST …/campaigns takes `active`. The real Go handler's CreateCampaignInput has no Active field — every
// campaign is created active server-side (apps/api/internal/leads/service.go) — so this stays false until the API adds it.
const CREATE_ACCEPTS_ACTIVE = false;

const samePlans = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** What the form starts with: empty, or a copy of a campaign (Duplicate, ?from={id}). */
export interface NewCampaignStart { name: string; description: string; plans: string[] }
const EMPTY: NewCampaignStart = { name: '', description: '', plans: [] };

export function NewCampaignForm({ studioId, studioSlug, initial = EMPTY }: {
  studioId: string; studioSlug: string; businessName: string; logoUrl?: string; brandColor?: string; heroImageUrl?: string; siteUrl?: string; initial?: NewCampaignStart;
}) {
  const router = useRouter();
  const [start] = useState(initial); // what "unsaved changes" is measured against
  const [name, setName] = useState(start.name);
  const [manualSlug, setManualSlug] = useState<string | null>(null); // null: the link follows the name
  const [description, setDescription] = useState(start.description);
  const [plans, setPlans] = useState<string[]>(start.plans);
  const [pending, setPending] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const plansRef = useRef<HTMLInputElement>(null);
  // Focus is asked for here and given after the render, when the field exists and is enabled again (e.g. after a failed save).
  const [focusOn, setFocusOn] = useState<{ field: Field; select?: boolean } | null>(null);
  useEffect(() => {
    if (!focusOn) return;
    const el = { name: nameRef, slug: slugRef, description: descRef, fitnessPlans: plansRef }[focusOn.field].current;
    el?.focus();
    if (focusOn.select) el?.select();
  }, [focusOn]);

  const editing = manualSlug !== null;
  const slug = editing ? manualSlug : campaignSlug(name);
  const dirty = name !== start.name || description !== start.description || !samePlans(plans, start.plans) || pending.trim() !== '' || (editing && campaignSlug(manualSlug) !== campaignSlug(name));
  useDiscardGuard(dirty && !done);

  const errorCount = Object.values(errors).filter(Boolean).length;
  const clear = (...keys: Field[]) => setErrors((e) => (keys.some((k) => e[k]) ? Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k as Field))) : e));
  const focusField = (field: Field, select?: boolean) => setFocusOn({ field, select });

  const goBack = () => { if (window.history.length > 1) router.back(); else router.push(`/admin/studios/${studioId}/campaigns`); };
  async function cancel() {
    if (dirty && !(await askToDiscard())) return;
    setDone(true); // leaving on purpose: no second question
    goBack();
  }

  function startEditing() { setManualSlug(slug); focusField('slug', true); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const finalPlans = pending.trim() ? addPlans(plans, pending).plans : plans;
    if (pending.trim()) { setPlans(finalPlans); setPending(''); }
    const local = clientErrors(name);
    setErrors(local);
    setAttempted(true);
    const first = firstError(local);
    if (first) { focusField(first); return; } // no request while something is wrong
    const finalSlug = campaignSlug(slug); // trims a dash left over from typing; "" lets the server make the link
    if (editing) setManualSlug(finalSlug);
    setSubmitting(true);
    try {
      const created = await api<Campaign>(`/api/v1/studios/${studioId}/campaigns`, {
        method: 'POST',
        json: { name: name.trim(), slug: finalSlug, description, fitnessPlans: finalPlans },
      });
      if (!created?.id) throw new Error('The API returned no campaign id');
      setDone(true);
      toast('Campaign created');
      // replace, so Back doesn't return to a filled-in form.
      router.replace(`/admin/studios/${studioId}/campaigns/${created.id}`);
    } catch (err) {
      const fields = err instanceof ApiError ? serverErrors(err.details) : {};
      const code = err instanceof ApiError ? err.code : undefined;
      if (code === 'slug_taken') fields.slug = SLUG_TAKEN;
      const where = firstError(fields);
      if (where) {
        if (fields.slug) setManualSlug(finalSlug); // opens the link for editing
        setErrors(fields);
        focusField(where);
      } else {
        toast('Couldn’t create the campaign. Try again.', 'error');
      }
      setSubmitting(false);
    }
  }

  const prefix = `…/l/${studioSlug}/`;

  return (
    /* The two cards always run edge to edge with the top bar, split about 3:2 (the preview is a placeholder until the
       public lead-capture page is ported to this design — see CampaignPreview in web-developer-handoff). */
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 pb-6 min-[1100px]:grid-cols-[minmax(0,1.47fr)_minmax(360px,1fr)]">
      <form onSubmit={submit} noValidate className="w-full min-w-0 rounded-2xl border border-[#ECE8E2] bg-white p-5 shadow-card">
        {attempted && errorCount > 0 && (
          <div role="alert" className="mb-4 flex items-center gap-2.5 rounded-[12px] bg-[#FCE7EC] px-3.5 py-2.5 text-[14px] font-medium text-red-700">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /> {bannerText(errorCount)}
          </div>
        )}
        <h2 className="font-display text-[22px] font-normal leading-tight text-site-ink2">Campaign details</h2>

        <div className="mt-4 space-y-5">
          <div>
            <label htmlFor="name" className={labelCls}>Campaign name</label>
            <Input
              ref={nameRef} id="name" fieldSize="dense" placeholder="e.g. Weekend brunch launch" value={name} invalid={!!errors.name} aria-required="true"
              aria-describedby={errors.name ? 'name-error' : undefined} disabled={submitting}
              onChange={(e) => { const v = e.target.value; setName(v); if (v.trim()) clear('name'); if (!editing) clear('slug'); }}
              onBlur={() => { if (!name.trim()) setErrors((x) => ({ ...x, ...clientErrors(name) })); }}
            />
            <FieldError id="name-error">{errors.name}</FieldError>
          </div>

          <LinkField
            prefix={prefix} value={editing ? manualSlug : slug} editing={editing} inputRef={slugRef} error={errors.slug} disabled={submitting}
            emptyText={!slug && name.trim() ? 'A link is made for you when you create it' : undefined}
            hint="Made from the name. Only lowercase letters, numbers and dashes."
            onEdit={startEditing}
            onChange={(v) => { setManualSlug(typingSlug(v)); clear('slug'); }}
            onBlur={() => setManualSlug((s) => (s === null ? s : campaignSlug(s)))}
            onReset={() => { setManualSlug(null); clear('slug'); }}
          />

          <div>
            <label htmlFor="description" className={labelCls}>Description (optional)</label>
            <Textarea
              ref={descRef} id="description" rows={3} placeholder="Shown above the form on your page" value={description} invalid={!!errors.description}
              aria-describedby={errors.description ? 'description-error' : undefined} disabled={submitting} className="!min-h-[84px] !text-[14px]"
              onChange={(e) => { setDescription(e.target.value); clear('description'); }}
            />
            <div className="mt-1 flex items-start justify-between gap-3">
              <div className="[&>p]:mt-0.5"><FieldError id="description-error">{errors.description}</FieldError></div>
              <p className="ml-auto shrink-0 pt-0.5 text-[13px] tabular-nums text-site-ink/55">{description.length} {description.length === 1 ? 'character' : 'characters'}</p>
            </div>
          </div>

          <div>
            <label htmlFor="plans" className={labelCls}>Plans or services (optional)</label>
            <PlanChips ref={plansRef} id="plans" plans={plans} onChange={(p) => { setPlans(p); clear('fitnessPlans'); }} pending={pending} onPending={setPending} invalid={!!errors.fitnessPlans} describedBy={errors.fitnessPlans ? 'plans-error' : 'plans-hint'} />
            {errors.fitnessPlans
              ? <FieldError id="plans-error">{errors.fitnessPlans}</FieldError>
              : <p id="plans-hint" className={hintCls}>Customers pick one on your form. The first one is the default for leads you add yourself.</p>}
          </div>
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-[#ECE8E2] pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => void cancel()} disabled={submitting} className="w-full sm:w-auto">Cancel</Button>
          <Button type="submit" disabled={submitting} loading={submitting} leftIcon={<Plus className="h-4 w-4" />} className="w-full sm:w-auto">{submitting ? 'Creating…' : 'Create campaign'}</Button>
        </div>
      </form>

      {/* Live preview of the public page isn't available yet — it depends on porting the public lead-capture page
          (app/l/[studioSlug]/[campaignSlug]) to this design, which is its own pass. Shown honestly as "not yet", not faked. */}
      <aside aria-label="Preview" className="w-full min-w-0 min-[1100px]:sticky min-[1100px]:top-0">
        <div className="rounded-2xl border border-dashed border-[#ECE8E2] bg-white/60 p-6 text-center shadow-card">
          <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full bg-[#F3F1EE] text-site-ink/50">
            <Eye className="h-5 w-5" />
          </div>
          <p className="text-[14px] font-medium text-site-ink2">Live preview coming soon</p>
          <p className="mt-1 text-[13px] leading-5 text-site-ink/55">
            This panel will mirror your public page as you type. For now, save the campaign and use “Preview live page” to see it.
          </p>
        </div>
      </aside>
    </div>
  );
}
