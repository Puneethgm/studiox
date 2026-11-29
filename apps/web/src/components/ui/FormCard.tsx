'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FieldError } from '@/components/ui/Label';
import { toast } from '@/components/ui/toast';
import { useUnsavedWarning } from '@/lib/useUnsavedWarning';

export type SaveResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };
type Errors<T> = Partial<Record<keyof T, string>>;

/**
 * A settings card that is its own small form (the editing model of Settings, screen 08): fields on top, and **Save** and
 * **Discard** in the footer, shown only once something changed. Leaving the page with unsaved changes asks first.
 *
 *   <FormCard title="Contact" initial={{ email, phone }} validate={…} onSave={(v) => saveContact(v)}>
 *     {({ values, set, errors }) => <Field label="Email" error={errors.email}>…</Field>}
 *   </FormCard>
 *
 * `validate` returns one message per invalid field. `onSave` returns `{ ok: true }` or `{ ok: false, error, fieldErrors? }`; it must not throw.
 * After a successful save the saved values become the new baseline. Change `key` to reset the card from new server data.
 */
export function FormCard<T extends Record<string, unknown>>({
  title, subtitle, action, initial, validate, onSave, successMessage = 'Saved', id, className, children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  initial: T;
  validate?: (values: T) => Errors<T>;
  onSave: (values: T) => Promise<SaveResult>;
  successMessage?: string;
  id?: string;
  className?: string;
  children: (ctx: { values: T; set: <K extends keyof T>(key: K, value: T[K]) => void; errors: Errors<T>; saving: boolean; dirty: boolean }) => ReactNode;
}) {
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState(initial);
  const [serverErrors, setServerErrors] = useState<Errors<T>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const dirty = JSON.stringify(values) !== JSON.stringify(saved);
  useUnsavedWarning(dirty);

  const found = validate?.(values) ?? {};
  // Problems show once the user has changed something (or tried to save), so an untouched card never starts out red.
  const errors: Errors<T> = dirty || tried ? { ...found, ...serverErrors } : {};
  const set = <K extends keyof T>(key: K, value: T[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setServerErrors((e) => ({ ...e, [key]: undefined }));
    setFormError(null);
  };
  const discard = () => { setValues(saved); setServerErrors({}); setFormError(null); setTried(false); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(found).some(Boolean)) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setSaving(true);
    setFormError(null);
    let res: SaveResult;
    try { res = await onSave(values); } catch (err) { res = { ok: false, error: err instanceof Error ? err.message : 'Couldn’t save. Try again.' }; }
    setSaving(false);
    if (!res.ok) {
      setServerErrors((res.fieldErrors ?? {}) as Errors<T>);
      setFormError(res.error);
      return;
    }
    setSaved(values);
    setTried(false);
    setServerErrors({});
    toast(successMessage);
  }

  return (
    <Card title={title} subtitle={subtitle} action={action} serifTitle id={id} className={className}>
      <form ref={formRef} onSubmit={submit} noValidate>
        <div className="space-y-4">{children({ values, set, errors, saving, dirty })}</div>
        {(dirty || formError) && (
          <div className="mt-5 flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            {formError && <div role="alert" className="mr-auto"><FieldError message={formError} /></div>}
            <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={saving || !dirty}>Discard</Button>
            <Button type="submit" size="sm" loading={saving} disabled={!dirty}>Save</Button>
          </div>
        )}
      </form>
    </Card>
  );
}
