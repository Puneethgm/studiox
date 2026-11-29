'use client';

// The "New role" / "Edit role" sheet: a name (required), a description, and the Access list: one checkbox row per section with a line
// saying what it opens. "Select all" and "Clear" sit above the list; two fixed notes sit under it (Team and Roles can't be granted, and
// Birthdays has no key, so everyone sees it). Checks run in the browser first; the API's own field errors go beside their fields, anything
// else at the top of the form. A dropped connection is caught and says so. Closing with changes asks "Discard changes?".

import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import type { PermissionSection } from '@/lib/permissionCatalog';
import type { StudioRole } from '@/lib/types';
import { createRole, updateRole } from './actions';
import { EMPTY_ROLE, SAVE_FAILED, formOf, isDirty, orderedKeys, splitDetails, toggleKey, validate, withKeys, type RoleForm } from './data';

export function RoleSheet({ studioId, role, sections, onClose }: { studioId: string; role: StudioRole | null; sections: PermissionSection[]; onClose: () => void }) {
  const [initial] = useState<RoleForm>(() => (role ? formOf(role) : EMPTY_ROLE));
  const [form, setForm] = useState<RoleForm>(initial);
  const [nameError, setNameError] = useState('');
  const [general, setGeneral] = useState('');
  const [saving, setSaving] = useState(false);
  const formId = useId();
  const groupId = useId();
  const nameEl = useRef<HTMLInputElement>(null);

  // Keys this role already holds that the catalog doesn't list stay in the list, so saving never drops one silently.
  const [rows] = useState(() => withKeys(sections, initial.permissionKeys));
  const allKeys = rows.map((s) => s.key);
  const hasBirthdays = rows.some((s) => s.key === 'birthdays');

  async function close() {
    if (saving) return;
    if (isDirty(initial, form) && !(await confirmDialog({ title: 'Discard changes?', message: role ? 'Your changes to this role won’t be saved.' : 'The role you started won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setGeneral('');
    const found = validate(form);
    setNameError(found.name ?? '');
    if (found.name) return nameEl.current?.focus();

    const body = { name: form.name.trim(), description: form.description.trim(), permissionKeys: orderedKeys(rows, form.permissionKeys) };
    setSaving(true);
    try {
      const res = role ? await updateRole(studioId, role.id, body) : await createRole(studioId, body);
      if (!res.ok) {
        const d = splitDetails(res.details);
        setNameError(d.name ?? '');
        setGeneral(d.general ?? (d.name ? '' : res.error));
        if (d.name) nameEl.current?.focus();
        return;
      }
      toast(role ? 'Role saved' : 'Role created');
      onClose();
    } catch {
      setGeneral(SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  const footer = (
    <>
      <Button type="button" variant="outline" onClick={() => void close()}>Cancel</Button>
      <Button type="submit" form={formId} disabled={saving} suppressHydrationWarning>{saving ? 'Saving…' : 'Save role'}</Button>
    </>
  );

  return (
    <Sheet open onClose={() => void close()} title={role ? 'Edit role' : 'New role'} footer={footer}>
      <form id={formId} onSubmit={submit} noValidate className="space-y-5">
        {general && <p role="alert" className="rounded-[12px] bg-red-50 px-3.5 py-2.5 text-[13px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">{general}</p>}

        <Field label="Name" error={nameError}>
          {(id, d) => (
            <Input
              ref={nameEl} id={id} aria-describedby={d} autoFocus autoComplete="off" placeholder="e.g. Front desk" value={form.name} invalid={!!nameError}
              onChange={(e) => { setForm((f) => ({ ...f, name: e.target.value })); setNameError(''); }}
            />
          )}
        </Field>

        <Field label="Description" optional>
          {(id) => <Textarea id={id} placeholder="What this role is for" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />}
        </Field>

        <div role="group" aria-labelledby={groupId}>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p id={groupId} className="flex items-baseline gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
              Access <span className="font-normal text-[var(--text-secondary)]">{form.permissionKeys.length} of {allKeys.length}</span>
            </p>
            <div className="flex shrink-0 gap-1">
              <Button type="button" size="sm" variant="ghost" disabled={form.permissionKeys.length === allKeys.length} onClick={() => setForm((f) => ({ ...f, permissionKeys: allKeys }))}>Select all</Button>
              <Button type="button" size="sm" variant="ghost" disabled={form.permissionKeys.length === 0} onClick={() => setForm((f) => ({ ...f, permissionKeys: [] }))}>Clear</Button>
            </div>
          </div>
          <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-[12px] border border-[var(--border-default)]">
            {rows.map((s) => (
              <label key={s.key} className="flex cursor-pointer items-start gap-3 px-3.5 py-3 transition-colors hover:bg-site-ink/[.03]">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-site-ink2" checked={form.permissionKeys.includes(s.key)} onChange={() => setForm((f) => ({ ...f, permissionKeys: toggleKey(f.permissionKeys, s.key) }))} />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium leading-5 text-site-ink2">{s.label}</span>
                  {s.description && <span className="mt-0.5 block text-[13px] leading-[18px] text-site-ink/60">{s.description}</span>}
                </span>
              </label>
            ))}
          </div>
          <div className="mt-2.5 space-y-0.5 text-[13px] leading-5 text-site-ink/60">
            <p>Team and Roles are only for business admins.</p>
            {!hasBirthdays && <p>Birthdays is visible to everyone.</p>}
          </div>
        </div>

      </form>
    </Sheet>
  );
}
