'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { FieldError, Label } from '@/components/ui/Label';
import { toast } from '@/components/ui/toast';
import { rotatePlatformAIProviderKey, type AIProvider } from '../ai-provider-actions';
import { SecretField } from './SecretField';

/** Replace a saved key with a new one. The old key stops working at once, so the dialog says so. */
export function RotateKeyDialog({
  provider,
  label,
  keyPrefix,
  onClose,
  onDone,
}: {
  provider: AIProvider;
  label: string;
  keyPrefix: string;
  onClose: () => void;
  /** Called after the key was replaced, with the new key (for its last four characters). */
  onDone: (newKey: string) => void;
}) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => { if (!busy) onClose(); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next = key.trim();
    if (!next || busy) return;
    setBusy(true);
    setError('');
    const r = await rotatePlatformAIProviderKey(provider, next);
    setBusy(false);
    if (!r.ok) return setError(r.details?.apiKey || r.error);
    toast('Key replaced');
    onDone(next);
  }

  return (
    <Dialog open onClose={close} widthClassName="max-w-md">
      <DialogHeader icon={<KeyRound />} title="Rotate key" onClose={close} />
      <form onSubmit={submit}>
        <div className="space-y-4 px-6 py-5">
          <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
            {`Replace the ${label} key? The old key stops working immediately.`}
          </p>
          <div>
            <Label htmlFor="rotate-key">New API key</Label>
            <SecretField
              id="rotate-key"
              autoFocus
              value={key}
              onChange={(e) => setKey(e.target.value)}
              invalid={!!error}
              placeholder={`Paste the new key… (${keyPrefix})`}
              aria-describedby={error ? 'rotate-key-error' : undefined}
            />
            {error && <div id="rotate-key-error" role="alert"><FieldError message={error} /></div>}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-site-ink/[0.07] px-6 py-4 dark:border-zinc-800">
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!key.trim()}>Replace key</Button>
        </div>
      </form>
    </Dialog>
  );
}
