'use client';

// The "Add teammate" dialog: first name, last name, username, email and a role, with what that role can see underneath (the labels the
// Roles page shows, through lib/permissionCatalog). Checks run in the browser first (sentence-case messages, a real email check); the
// API's own field errors (`details`) go beside their fields, anything else under the form. A dropped connection is caught and says so.
// Closing with something typed asks "Discard changes?".

import { Users } from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { FieldError } from '@/components/ui/Label';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { permissionLabels } from '@/lib/permissionCatalog';
import type { Permission, StudioRole } from '@/lib/types';
import { createStudioUser } from './actions';
import { ADD_FAILED, EMPTY_FORM, callName, isDirty, splitDetails, validate, type TeammateForm } from './data';

export const INVITE_HINT = 'They’ll get a welcome email with a temporary password, and will be asked to set their own when they first sign in.';

type Errors = Partial<Record<keyof TeammateForm, string>>;

export function AddTeammateDialog({ studioId, roles, permissions, onClose }: { studioId: string; roles: StudioRole[]; permissions: Permission[]; onClose: () => void }) {
  const [form, setForm] = useState<TeammateForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Errors>({});
  const [general, setGeneral] = useState('');
  const [saving, setSaving] = useState(false);
  const formEl = useRef<HTMLFormElement>(null);

  const set = (key: keyof TeammateForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((x) => (x[key] ? { ...x, [key]: undefined } : x));
  };
  const focusFirstError = () => requestAnimationFrame(() => formEl.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

  async function close() {
    if (saving) return;
    if (isDirty(form) && !(await confirmDialog({ title: 'Discard changes?', message: 'The teammate you started adding won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setGeneral('');
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return focusFirstError();

    const body = { firstName: form.firstName.trim(), lastName: form.lastName.trim(), username: form.username.trim(), email: form.email.trim(), roleId: form.roleId };
    setSaving(true);
    try {
      const res = await createStudioUser(studioId, body);
      if (!res.ok) {
        const { fields, general: other } = splitDetails(res.details);
        setErrors(fields);
        setGeneral(other ?? (Object.keys(fields).length > 0 ? '' : res.error));
        focusFirstError();
        return;
      }
      toast(`${callName(res.user)} added. They’ll get a welcome email.`);
      onClose();
    } catch {
      setGeneral(ADD_FAILED);
    } finally {
      setSaving(false);
    }
  }

  const role = roles.find((r) => r.id === form.roleId) ?? null;

  return (
    <Dialog open onClose={() => void close()} widthClassName="max-w-xl">
      <DialogHeader icon={<Users />} title="Add teammate" onClose={() => void close()} />
      <form ref={formEl} onSubmit={submit} noValidate className="max-h-[calc(92vh-64px)] space-y-4 overflow-y-auto px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="First name" error={errors.firstName}>
            {(id, d) => <Input id={id} aria-describedby={d} autoComplete="off" value={form.firstName} onChange={set('firstName')} invalid={!!errors.firstName} />}
          </Field>
          <Field label="Last name" error={errors.lastName}>
            {(id, d) => <Input id={id} aria-describedby={d} autoComplete="off" value={form.lastName} onChange={set('lastName')} invalid={!!errors.lastName} />}
          </Field>
          <Field label="Username" error={errors.username}>
            {(id, d) => <Input id={id} aria-describedby={d} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="e.g. jsmith" value={form.username} onChange={set('username')} invalid={!!errors.username} />}
          </Field>
          <Field label="Email" error={errors.email}>
            {(id, d) => <Input id={id} aria-describedby={d} type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} value={form.email} onChange={set('email')} invalid={!!errors.email} />}
          </Field>
          <Field label="Role" error={errors.roleId} className="sm:col-span-2">
            {(id, d) => (
              <Select id={id} aria-describedby={d} aria-invalid={!!errors.roleId || undefined} value={form.roleId} onChange={set('roleId')} invalid={!!errors.roleId}>
                <option value="">Choose a role</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}{r.active ? '' : ' (inactive)'}</option>)}
              </Select>
            )}
          </Field>
        </div>

        {role && (
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">What this role can see</p>
            {!role.active && <p className="mb-1.5 text-[13px] text-amber-700 dark:text-amber-400">This role is inactive. The teammate won’t be able to sign in until it’s reactivated.</p>}
            <div className="flex flex-wrap gap-1.5">
              {role.permissionKeys.length === 0
                ? <Badge tone="neutral">No access granted</Badge>
                : permissionLabels(permissions, role.permissionKeys).map((label, i) => <Badge key={`${role.permissionKeys[i]}`} tone="brand">{label}</Badge>)}
            </div>
          </div>
        )}

        <p className="text-[13px] text-site-ink/60">{INVITE_HINT}</p>

        <FieldError message={general} />

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={() => void close()}>Cancel</Button>
          <Button type="submit" disabled={saving} suppressHydrationWarning>{saving ? 'Adding…' : 'Add teammate'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
