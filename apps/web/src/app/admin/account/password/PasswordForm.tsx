'use client';

// "Change password": reachable from the account menu so every role can get to it, not just via business Settings.

import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import { toast } from '@/components/ui/toast';
import { useUnsavedWarning } from '@/lib/useUnsavedWarning';
import { changeMyPassword } from '@/app/admin/studios/[studioId]/settings/actions';

interface PasswordValues { currentPassword: string; newPassword: string; confirmPassword: string }
type Key = keyof PasswordValues;
const EMPTY: PasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' };
const FIELDS: { key: Key; label: string; autoComplete: string }[] = [
  { key: 'currentPassword', label: 'Current password', autoComplete: 'current-password' },
  { key: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  { key: 'confirmPassword', label: 'Confirm new password', autoComplete: 'new-password' },
];

/** What is wrong with what was typed, by field — before it's even sent. Nothing = ready to send. */
function clientProblems(v: PasswordValues): Partial<PasswordValues> {
  const found: Partial<PasswordValues> = {};
  if (v.newPassword.length < 8) found.newPassword = 'Use at least 8 characters.';
  else if (v.newPassword === v.currentPassword) found.newPassword = "Choose a password you haven't used here";
  if (v.confirmPassword !== v.newPassword) found.confirmPassword = "Passwords don't match";
  return found;
}

export function PasswordForm({ email }: { email: string }) {
  const uid = useId();
  const [values, setValues] = useState(EMPTY);
  const [shown, setShown] = useState<Partial<Record<Key, boolean>>>({});
  const [left, setLeft] = useState<Partial<Record<Key, boolean>>>({});
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<Partial<PasswordValues>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const inputs = useRef<Partial<Record<Key, HTMLInputElement | null>>>({});

  useUnsavedWarning(Object.values(values).some(Boolean));

  const found = clientProblems(values);
  // A problem shows once its field was left, or after a try; what the server says about a field wins.
  const errorFor = (k: Key) => server[k] ?? (tried || left[k] ? found[k] : undefined);
  const filled = FIELDS.every((f) => values[f.key] !== '');
  // Where focus goes once the answer is in. Asking any earlier would be too soon: a disabled field can't take it.
  const focusNext = useRef<Key | null>(null);
  useEffect(() => {
    if (saving || !focusNext.current) return;
    inputs.current[focusNext.current]?.focus();
    focusNext.current = null;
  }, [saving]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!filled || saving) return;
    setTried(true);
    const wrong = FIELDS.find((f) => found[f.key]);
    if (wrong) { inputs.current[wrong.key]?.focus(); return; }
    setSaving(true);
    setFormError('');
    setServer({});
    try {
      const res = await changeMyPassword(values);
      if (res.ok) {
        setValues(EMPTY);
        setLeft({});
        setTried(false);
        setShown({});
        toast('Password updated');
        focusNext.current = 'currentPassword';
      } else {
        const fields: Partial<PasswordValues> = {};
        if (res.details?.currentPassword || /current_password|wrong_password|invalid_credentials/.test(res.code ?? '')) {
          fields.currentPassword = "That isn't your current password";
        }
        if (res.details?.newPassword) fields.newPassword = res.details.newPassword;
        if (res.details?.confirmPassword) fields.confirmPassword = res.details.confirmPassword;
        setServer(fields);
        setFormError(Object.keys(fields).length ? '' : (res.error || 'Something went wrong. Try again.'));
        focusNext.current = FIELDS.find((f) => fields[f.key])?.key ?? null;
      }
    } catch {
      setFormError('Could not connect. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[480px] pt-3 xl:pt-8">
      <section aria-labelledby={`${uid}-title`} className="rounded-[14px] border border-[#ECE8E2] bg-white p-5 shadow-[0_1px_2px_rgba(18,19,24,.04),0_8px_24px_-12px_rgba(18,19,24,.12)] dark:border-white/10 dark:bg-zinc-900">
        <h2 id={`${uid}-title`} className="font-display text-[22px] font-normal leading-6 tracking-[-0.01em] text-site-ink2 dark:text-zinc-100">Change password</h2>
        <p id={`${uid}-rule`} className="mt-1 text-[13px] leading-4 text-site-ink/60 dark:text-zinc-400">Use at least 8 characters.</p>

        <form noValidate onSubmit={submit} className="mt-4">
          {/* For password managers: which account this password belongs to. */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <div className="space-y-3.5">
            {FIELDS.map(({ key, label, autoComplete }) => {
              const id = `${uid}-${key}`, error = errorFor(key), visible = !!shown[key];
              return (
                <div key={key}>
                  <label htmlFor={id} className="mb-1.5 block text-[14px] font-medium leading-5 text-site-ink2 dark:text-zinc-200">{label}</label>
                  <TextField
                    ref={(el) => { inputs.current[key] = el; }}
                    id={id} name={key} fieldSize="dense" type={visible ? 'text' : 'password'} autoComplete={autoComplete} spellCheck={false}
                    value={values[key]} disabled={saving} invalid={!!error}
                    aria-describedby={error ? `${id}-error` : key === 'newPassword' ? `${uid}-rule` : undefined}
                    onChange={(e) => { setValues((v) => ({ ...v, [key]: e.target.value })); setServer((s) => ({ ...s, [key]: undefined })); setFormError(''); }}
                    // Leaving an empty field says nothing: the button stays off until all three have text.
                    onBlur={() => { if (values[key]) setLeft((l) => ({ ...l, [key]: true })); }}
                    suffix={
                      <IconButton label={visible ? 'Hide password' : 'Show password'} aria-controls={id} disabled={saving} className="mr-0.5 shrink-0"
                        onMouseDown={(e) => e.preventDefault()} // the cursor stays in the field, so showing it doesn't count as leaving
                        onClick={() => setShown((s) => ({ ...s, [key]: !s[key] }))}>
                        {visible ? <EyeOff /> : <Eye />}
                      </IconButton>
                    }
                  />
                  {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] font-medium leading-4 text-red-600 dark:text-red-400">{error}</p>}
                </div>
              );
            })}
          </div>

          {formError && <p role="alert" className="mt-4 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-[14px] leading-5 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{formError}</p>}

          <Button type="submit" size="md" className="mt-4" loading={saving} disabled={!filled || saving}>{saving ? 'Updating…' : 'Update password'}</Button>
          <p className="mt-2.5 text-[13px] leading-4 text-site-ink/60 dark:text-zinc-400">This changes your password, not your teammates&apos;.</p>
        </form>
      </section>
    </div>
  );
}
