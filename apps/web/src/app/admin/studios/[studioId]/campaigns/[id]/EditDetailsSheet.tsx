'use client';

// "Edit details": name, link and description in a side sheet. Only what changed is sent. Closing with changes asks first.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import type { Campaign } from '@/lib/types';
import { FieldError, LinkField, labelCls } from '../formFields';
import { SLUG_TAKEN, campaignSlug, serverErrors, typingSlug } from '../new/data';
import { changedDetails, detailErrors, type DetailErrors, type Details } from './data';
import { updateCampaignDetails, type CampaignRef } from './plans-actions';

const FORM_ID = 'edit-campaign-form';
const FAILED = 'Couldn’t save the changes. Try again.';

export function EditDetailsSheet({ open, onClose, at, campaign }: { open: boolean; onClose: () => void; at: CampaignRef; campaign: Campaign }) {
  const router = useRouter();
  const saved: Details = { name: campaign.name, slug: campaign.slug, description: campaign.description ?? '' };
  const [draft, setDraft] = useState(saved);
  const [editingLink, setEditingLink] = useState(false);
  const [errors, setErrors] = useState<DetailErrors>({});
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  // Focus is asked for here and given after the render, when the field exists and is enabled again.
  const [focusOn, setFocusOn] = useState<{ field: keyof Details; select?: boolean } | null>(null);
  useEffect(() => {
    if (!focusOn) return;
    const el = { name: nameRef, slug: slugRef, description: descRef }[focusOn.field].current;
    el?.focus();
    if (focusOn.select) el?.select();
  }, [focusOn]);

  // Each time it opens: the saved values, with the link closed.
  useEffect(() => {
    if (!open) return;
    setDraft(saved); setEditingLink(false); setErrors({}); setSaving(false); setFocusOn(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens; a background refresh must not reset a half-edited form
  }, [open]);

  const changes = changedDetails(saved, draft);
  const dirty = Object.keys(changes).length > 0;
  const linkChanged = changes.slug !== undefined;

  const set = (key: keyof Details, value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  async function close() {
    if (saving) return;
    if (dirty && !(await confirmDialog({ title: 'Discard your changes?', message: 'Your edits to this campaign won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', plain: true }))) return;
    onClose();
  }

  function show(found: DetailErrors) {
    setErrors(found);
    if (found.slug) setEditingLink(true);
    const first = (['name', 'slug', 'description'] as const).find((k) => found[k]);
    if (first) setFocusOn({ field: first });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !dirty) return;
    const local = detailErrors(changes);
    if (Object.keys(local).length > 0) { show(local); return; }
    setSaving(true);
    setErrors({});
    try {
      const res = await updateCampaignDetails(at, changes);
      if (!res.ok) {
        const fields: DetailErrors = serverErrors(res.details) as DetailErrors;
        if (res.code === 'slug_taken') fields.slug = SLUG_TAKEN;
        if (fields.name || fields.slug || fields.description) show(fields);
        else toast(FAILED, 'error');
        return;
      }
      onClose();
      toast('Campaign updated');
      router.refresh();
    } catch {
      toast(FAILED, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open} onClose={() => void close()} title="Edit details" narrow fullBelow="sm"
      footer={<>
        <Button variant="secondary" disabled={saving} onClick={() => void close()}>Cancel</Button>
        <Button type="submit" form={FORM_ID} loading={saving} disabled={!dirty}>{saving ? 'Saving…' : 'Save changes'}</Button>
      </>}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="space-y-5">
        <div>
          <label htmlFor="edit-name" className={labelCls}>Campaign name</label>
          <Input
            ref={nameRef} id="edit-name" fieldSize="dense" value={draft.name} invalid={!!errors.name} aria-required="true" autoComplete="off"
            aria-describedby={errors.name ? 'edit-name-error' : undefined} disabled={saving} onChange={(e) => set('name', e.target.value)}
            onBlur={() => { if (!draft.name.trim()) setErrors((x) => ({ ...x, name: 'Enter a campaign name' })); }}
          />
          <FieldError id="edit-name-error">{errors.name}</FieldError>
        </div>

        <LinkField
          prefix={`…/l/${at.studioSlug}/`} value={draft.slug} editing={editingLink} inputRef={slugRef} error={errors.slug} disabled={saving}
          fullUrl={campaign.shareUrl || undefined} hint="Only lowercase letters, numbers and dashes."
          warning={linkChanged ? 'Changing the link breaks the old one. Anyone with the old link will see ‘Link not found’.' : undefined}
          onEdit={() => { setEditingLink(true); setFocusOn({ field: 'slug', select: true }); }}
          onChange={(v) => set('slug', typingSlug(v))}
          onBlur={() => setDraft((d) => (d.slug === saved.slug ? d : { ...d, slug: campaignSlug(d.slug) }))}
          onReset={() => { set('slug', saved.slug); setEditingLink(false); }}
        />

        <div>
          <label htmlFor="edit-description" className={labelCls}>Description (optional)</label>
          <Textarea
            ref={descRef} id="edit-description" rows={3} placeholder="Shown above the form on your page" value={draft.description} invalid={!!errors.description}
            aria-describedby={errors.description ? 'edit-description-error' : undefined} disabled={saving} className="!min-h-[84px] !text-[14px]"
            onChange={(e) => set('description', e.target.value)}
          />
          <div className="mt-1 flex items-start justify-between gap-3">
            <div className="[&>p]:mt-0.5"><FieldError id="edit-description-error">{errors.description}</FieldError></div>
            <p className="ml-auto shrink-0 pt-0.5 text-[13px] tabular-nums text-site-ink/55">{draft.description.length} {draft.description.length === 1 ? 'character' : 'characters'}</p>
          </div>
        </div>
      </form>
    </Sheet>
  );
}
