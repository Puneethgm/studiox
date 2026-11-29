'use client';

// "New tree": the button and its dialog. Name (required) and the lead stages the tree is used for (none = every lead). On success the
// browser goes to the new tree's editor; a failure shows the API's own message, or "Couldn’t create the tree. Try again."
import { Network, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { cn } from '@/lib/cn';
import { mockAddTree } from '@/lib/mock/businessDecisionTrees';
import { isMockMode } from '@/lib/mock/mockFetch';
import { LEAD_STATUSES, LEAD_STATUS_LABELS, type LeadStatus } from '@/lib/types';
import { createTree } from './actions';

const FALLBACK = 'Couldn’t create the tree. Try again.';

export function NewTreeButton({ studioId, variant = 'primary', iconOnlyOnPhones }: { studioId: string; variant?: 'primary' | 'secondary'; iconOnlyOnPhones?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [statuses, setStatuses] = useState<LeadStatus[]>([]);
  const [nameError, setNameError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const dirty = name.trim() !== '' || statuses.length > 0;

  function openDialog() {
    setName(''); setStatuses([]); setNameError(''); setError('');
    setOpen(true);
  }

  async function close() {
    if (saving) return;
    if (dirty && !(await confirmDialog({ title: 'Discard changes?', message: 'This tree hasn’t been created yet.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger', destructive: true }))) return;
    setOpen(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) { setNameError('Enter a tree name.'); return; }
    setSaving(true);
    setError('');
    try {
      const r = await createTree(studioId, name, statuses);
      if (!r.ok) { setError(r.error || FALLBACK); return; }
      if (isMockMode()) mockAddTree(studioId, r.tree); // demo: the editor reads this copy in the browser
      setOpen(false);
      router.push(`/admin/studios/${studioId}/decision-trees/${r.tree.id}`);
    } catch {
      setError(FALLBACK);
    } finally {
      setSaving(false);
    }
  }

  const toggle = (s: LeadStatus) => setStatuses((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <>
      <Button
        variant={variant} onClick={openDialog} leftIcon={<Plus className="h-4 w-4" />} aria-label="New tree"
        className={cn(iconOnlyOnPhones && 'shrink-0 px-2.5 max-sm:gap-0 sm:px-4')}
      >
        <span className={cn(iconOnlyOnPhones && 'hidden sm:inline')}>New tree</span>
      </Button>

      <Dialog open={open} onClose={close} widthClassName="max-w-[480px]">
        <DialogHeader icon={<Network />} title="New decision tree" onClose={close} />
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-5 overflow-y-auto px-6 py-5">
            <Field label="Tree name" error={nameError}>
              {(id, describedBy) => (
                <Input
                  id={id} aria-describedby={describedBy} autoFocus invalid={!!nameError} placeholder="e.g. New enquiry triage"
                  value={name} onChange={(e) => { setName(e.target.value); setNameError(''); setError(''); }}
                />
              )}
            </Field>

            <fieldset>
              <legend className="mb-2 text-[14px] font-medium text-[var(--text-primary)]">Used for</legend>
              <div className="grid grid-cols-2 gap-2">
                {LEAD_STATUSES.map((s) => {
                  const on = statuses.includes(s);
                  return (
                    <label key={s} className={cn('flex h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 text-[15px] text-site-ink2 transition-colors', on ? 'border-site-ink2 bg-site-ink/[.04]' : 'border-[var(--border-default)] hover:border-zinc-300')}>
                      <input type="checkbox" checked={on} onChange={() => toggle(s)} className="h-4 w-4 cursor-pointer accent-site-ink2" />
                      {LEAD_STATUS_LABELS[s]}
                    </label>
                  );
                })}
              </div>
              <p className="mt-2 text-[13px] leading-5 text-site-ink/60">Leave empty to use it for all leads.</p>
            </fieldset>

            {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
          </div>
          <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
            <Button variant="ghost" disabled={saving} onClick={close}>Cancel</Button>
            <Button type="submit" loading={saving}>Create tree</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
