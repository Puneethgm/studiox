'use client';

import { useState } from 'react';
import { BrandLogo } from '@/components/site/BrandLogo';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, TextField } from '@/components/ui/Field';
import { toast } from '@/components/ui/toast';
import { useUnsavedWarning } from '@/lib/useUnsavedWarning';
import { SecretInput } from '../integrations/SecretRow';
import { OFFLINE } from '../messaging/saveResult';
import { testAndSaveMistralKey } from './actions';

export function DocumentReadingClient({ studioId, initial }: { studioId: string; initial: { hasApiKey: boolean; keySuffix?: string } }) {
  const [status, setStatus] = useState(initial);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [error, setError] = useState<string>();
  const typed = key.trim();
  useUnsavedWarning(typed !== '');

  // "Test and save" saves the typed key only if the test passes; with nothing typed, "Test saved key" tests the one on file.
  async function run(apiKey: string) {
    setBusy(apiKey ? 'save' : 'test');
    setError(undefined);
    const res = await testAndSaveMistralKey(studioId, apiKey).catch(() => ({ ok: false as const, error: OFFLINE }));
    setBusy(null);
    if (!res.ok) return setError(res.error);
    if (apiKey) {
      setStatus({ hasApiKey: true, keySuffix: apiKey.slice(-4) });
      setKey('');
      toast('Key tested and saved');
    } else {
      toast('The saved key works');
    }
  }

  const hint = status.hasApiKey
    ? `Saved${status.keySuffix ? `, ends in ${status.keySuffix}` : ''}. Stored encrypted; the full key is never shown.`
    : 'Stored encrypted. The full key is never shown once saved.';

  return (
    <Card
      serifTitle
      title={<span className="flex items-center gap-2.5"><BrandLogo name="Mistral" size={24} />Reading text from images</span>}
      subtitle="Used when you upload a photo or screenshot to your knowledge base. Your assistant’s reply AI is set up by the platform."
    >
      <form onSubmit={(e) => { e.preventDefault(); if (typed) void run(typed); }} noValidate>
        <div className="space-y-4">
          <Field label="Mistral API key" hint={hint} error={error}>
            {(id, describedBy) => (
              <SecretInput
                id={id} aria-describedby={describedBy} value={key} onChange={(e) => { setKey(e.target.value); setError(undefined); }} invalid={!!error}
                placeholder={status.hasApiKey ? '••••••••••••••••' : 'Paste your API key'} toggleName="Mistral API key"
              />
            )}
          </Field>
          <div className="border-t border-[var(--border-default)] pt-4">
            <Field label="Model" hint="Document reading uses this one model. There’s nothing to add or choose.">
              {(id, describedBy) => (
                <TextField
                  id={id} aria-describedby={describedBy} readOnly fieldSize="dense" className="font-mono" value="mistral-ocr-latest"
                  suffix={<Badge tone="neutral" className="mr-3">Fixed</Badge>}
                />
              )}
            </Field>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {status.hasApiKey && !typed && (
            <Button type="button" variant="secondary" size="sm" className="mr-auto" loading={busy === 'test'} disabled={busy !== null} onClick={() => void run('')}>Test saved key</Button>
          )}
          {typed && <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => { setKey(''); setError(undefined); }}>Discard</Button>}
          <Button type="submit" size="sm" loading={busy === 'save'} disabled={!typed || busy !== null}>Test and save</Button>
        </div>
      </form>
    </Card>
  );
}
