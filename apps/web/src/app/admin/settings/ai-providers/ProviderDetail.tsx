'use client';

import { useState } from 'react';
import { PowerOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { FieldError, Label } from '@/components/ui/Label';
import { toast } from '@/components/ui/toast';
import { setPlatformAIProviderKeyEnabled, testPlatformAIProviderKey, type AIProviderConfig } from '../ai-provider-actions';
import { ModelList, type UpdateProvider } from './ModelList';
import { StatusPill } from './ProviderBits';
import { RotateKeyDialog } from './RotateKeyDialog';
import { SecretField } from './SecretField';
import { lastFailure, since, statusOf, type ProviderMeta } from './providerState';

/** The open provider: its key (test, rotate, disable), the red failure band, and its models. */
export function ProviderDetail({
  meta,
  config,
  update,
  refetch,
}: {
  meta: ProviderMeta;
  /** Undefined when the API left this provider out ("Not set up"). */
  config: AIProviderConfig | undefined;
  update: UpdateProvider;
  /** Reloads every provider, so the pill, key suffix and model health follow what the server now says. */
  refetch: () => Promise<void>;
}) {
  const { id, label } = meta;
  const c: AIProviderConfig = config ?? { provider: id, hasApiKey: false, models: [] };
  const status = statusOf(config);
  const disabled = c.keyStatus === 'disabled';

  const [apiKey, setApiKey] = useState('');
  const [keyError, setKeyError] = useState('');
  const [testing, setTesting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [rotating, setRotating] = useState(false);

  const typed = apiKey.trim();
  const canTest = !!typed || c.hasApiKey; // an empty field re-tests the saved key

  async function test(e: React.FormEvent) {
    e.preventDefault();
    if (!canTest || testing) return;
    setKeyError('');
    setTesting(true);
    try {
      const r = await testPlatformAIProviderKey(id, typed);
      if (!r.ok) return setKeyError(r.details?.apiKey || r.error);
      toast('Connection OK');
      if (typed) {
        setApiKey('');
        update(id, (p) => ({ ...p, hasApiKey: true, keySuffix: typed.slice(-4) }));
      }
      await refetch();
    } finally {
      setTesting(false);
    }
  }

  async function toggleKey() {
    const enabling = disabled;
    if (!enabling) {
      const ok = await confirmDialog({
        title: `Disable ${label}?`,
        message: `AI replies stop using ${label} until you enable it again.`,
        confirmLabel: 'Disable',
        tone: 'danger',
        icon: PowerOff,
      });
      if (!ok) return;
    }
    setToggling(true);
    try {
      const r = await setPlatformAIProviderKeyEnabled(id, enabling);
      if (!r.ok) return toast(r.error, 'error');
      update(id, (p) => ({ ...p, keyStatus: enabling ? 'active' : 'disabled' }));
      toast(enabling ? `${label} enabled` : `${label} disabled`);
    } finally {
      setToggling(false);
    }
  }

  const failure = status === 'failing' ? lastFailure(c) : undefined;
  const fieldId = `${id}-api-key`;

  return (
    <>
      <Card
        serifTitle
        title={<span className="flex flex-wrap items-center gap-2.5">{label}<StatusPill status={status} /></span>}
        footer={<p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">Each business&apos;s own Mistral key (for document reading) is set in that business&apos;s settings.</p>}
      >
        <div className="space-y-6">
          <form onSubmit={test}>
            <Label htmlFor={fieldId}>API key</Label>
            <div className="flex flex-col gap-2 min-[1200px]:flex-row min-[1200px]:items-center">
              <div className="min-w-0 flex-1">
                <SecretField
                  id={fieldId}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  invalid={!!keyError}
                  placeholder={c.hasApiKey ? `•••• ${c.keySuffix ?? ''}`.trim() : `Paste your API key… (${meta.keyPrefix})`}
                  aria-describedby={keyError ? `${fieldId}-error` : undefined}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant={typed || !c.hasApiKey ? 'primary' : 'secondary'} loading={testing} disabled={!canTest}>Test key</Button>
                {c.hasApiKey && <Button variant="secondary" onClick={() => setRotating(true)}>Rotate key</Button>}
                {c.hasApiKey && <Button variant="ghost" loading={toggling} onClick={toggleKey}>{disabled ? 'Enable' : 'Disable'}</Button>}
              </div>
            </div>
            {keyError && <div id={`${fieldId}-error`} role="alert"><FieldError message={keyError} /></div>}
          </form>

          {status === 'failing' && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[14px] leading-relaxed text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
              {failure ? (
                <>
                  <span className="font-medium">Last test failed:</span>{' '}
                  <span className="break-words font-mono text-[13px]">{failure.lastTestError}</span>
                  {since(failure.lastTestedAt) && <span suppressHydrationWarning className="text-red-700/70 dark:text-red-400/70">{` · ${since(failure.lastTestedAt)}`}</span>}
                </>
              ) : (
                'This key is failing.'
              )}
            </div>
          )}

          <ModelList provider={id} config={c} update={update} />
        </div>
      </Card>

      {rotating && (
        <RotateKeyDialog
          provider={id}
          label={label}
          keyPrefix={meta.keyPrefix}
          onClose={() => setRotating(false)}
          onDone={(next) => {
            setRotating(false);
            update(id, (p) => ({ ...p, hasApiKey: true, keySuffix: next.slice(-4) }));
            void refetch();
          }}
        />
      )}
    </>
  );
}
