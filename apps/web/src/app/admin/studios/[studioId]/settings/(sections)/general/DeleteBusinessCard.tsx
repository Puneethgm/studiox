'use client';

import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, TextField } from '@/components/ui/Field';
import { FieldError } from '@/components/ui/Label';
import { api } from '@/lib/api';
import { redirectToLoginFromHere } from '@/lib/sessionGuard';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Asking to delete the business only emails a confirmation link; nothing is deleted until the link is opened.
 * Three guards, as before: the account email (left empty on purpose, so it is typed, not accepted), the word DELETE, and a tick box.
 * The labels "Delete business", "I’m sure I want to permanently delete this account" and "Confirm delete" are quoted by the help page.
 */
export function DeleteBusinessCard({ studioId }: { studioId: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [word, setWord] = useState('');
  const [sure, setSure] = useState(false);
  const [sending, setSending] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const ready = word === 'DELETE' && sure && email.trim() !== '';
  const close = () => { setOpen(false); setEmail(''); setWord(''); setSure(false); setEmailError(null); setError(null); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || sending) return;
    const to = email.trim();
    setError(null);
    if (!EMAIL_RE.test(to)) { setEmailError('Enter a valid email address.'); return; }
    setEmailError(null);
    setSending(true);
    try {
      await api(`/api/v1/me/studios/${studioId}/delete-account/request`, { method: 'POST', json: { email: to, confirm: true } });
      setSentTo(to);
    } catch (err) {
      const { message, details, code } = err as { message?: string; details?: Record<string, string>; code?: string };
      if (code === 'unauthorized') redirectToLoginFromHere();
      if (details?.email) setEmailError(details.email);
      else setError(message || 'Failed to request account deletion');
    } finally {
      setSending(false);
    }
  }

  return (
    <Card title="Delete business" serifTitle>
      {sentTo ? (
        <p role="status" className="text-[14px] leading-5 text-[var(--text-primary)]">
          Check your email at <strong className="font-medium">{sentTo}</strong> for a confirmation link. Nothing has been deleted yet — the account is only deleted once you click that link.
        </p>
      ) : (
        <>
          <p className="text-[14px] leading-5 text-[var(--text-secondary)]">Permanently delete this business and all its data. After it’s deleted you have 7 days to download a copy of your data.</p>
          {!open ? (
            <Button variant="danger" className="mt-4" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setOpen(true)}>Delete business</Button>
          ) : (
            <form onSubmit={submit} noValidate className="mt-4 max-w-md space-y-4">
              <Field label="Account email" hint="We’ll send the confirmation link here." error={emailError ?? undefined}>
                {(id, d) => <TextField id={id} aria-describedby={d} fieldSize="dense" type="email" inputMode="email" name="delete-confirm-email" autoComplete="off" autoFocus placeholder="you@yourbusiness.com" value={email} invalid={!!emailError}
                  onChange={(e) => { setEmail(e.target.value); setEmailError(null); }} />}
              </Field>
              <Field label="Type DELETE to confirm">
                {(id) => <TextField id={id} fieldSize="dense" autoComplete="off" spellCheck={false} placeholder="DELETE" value={word} onChange={(e) => setWord(e.target.value)} />}
              </Field>
              <label className="flex cursor-pointer items-start gap-2.5 text-[14px] leading-5 text-[var(--text-primary)]">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-site-ink2" checked={sure} onChange={(e) => setSure(e.target.checked)} />
                <span>I’m sure I want to permanently delete this account</span>
              </label>
              {error && <div role="alert"><FieldError message={error} /></div>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="danger" loading={sending} disabled={!ready}>Confirm delete</Button>
                <Button variant="outline" onClick={close} disabled={sending}>Cancel</Button>
              </div>
            </form>
          )}
        </>
      )}
    </Card>
  );
}
