'use client';

// The model that reads an uploaded CRM doc and drafts the mappings: a compact card with a "Change" popover.
// The same form is reused inline by the Add CRM sheet when nothing is configured yet.

import * as Popover from '@radix-ui/react-popover';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { FieldHint, Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { Panel, PanelTitle } from '../llm-monitoring/ui';
import { useCrm } from './store';
import { LLM_MODELS, LLM_PROVIDER_LABELS, type LlmProviderName } from './types';

const PROVIDERS = Object.keys(LLM_MODELS) as LlmProviderName[];

// Backend gap: there is no way to remove a stored custom key. The API treats a blank `apiKey` as "keep the key I
// have", so there is deliberately no "Remove custom key" button here until it accepts an explicit clear.
export function AiConfigForm({ onSaved, submitLabel = 'Save' }: { onSaved?: () => void; submitLabel?: string }) {
  const { ai, api } = useCrm();
  const id = useId();
  const [provider, setProvider] = useState<LlmProviderName>(ai.provider ?? 'claude');
  const [model, setModel] = useState(ai.model ?? LLM_MODELS[ai.provider ?? 'claude'][0]!);
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The saved model may not be in the frontend list (the demo has claude-sonnet-5-5): keep it selectable.
  const list = LLM_MODELS[provider];
  const current = ai.provider === provider && ai.model && !list.includes(ai.model) ? ai.model : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const r = await api.saveAi(provider, model, apiKey.trim()).catch(() => null);
    setPending(false);
    if (!r || !r.ok) { setError(r?.error ?? 'Could not reach the server. Check your connection and try again.'); return; }
    setApiKey('');
    toast('Doc-reading AI saved');
    onSaved?.();
  }

  return (
    <form onSubmit={submit} className="space-y-3.5">
      <div className="grid gap-3.5 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-provider`}>Provider</Label>
          <Select id={`${id}-provider`} value={provider} onChange={(e) => { const p = e.target.value as LlmProviderName; setProvider(p); setModel(LLM_MODELS[p][0]!); }}>
            {PROVIDERS.map((p) => <option key={p} value={p}>{LLM_PROVIDER_LABELS[p]}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor={`${id}-model`}>Model</Label>
          <Select id={`${id}-model`} value={model} onChange={(e) => setModel(e.target.value)}>
            {current && <option value={current}>{current} (current)</option>}
            {list.map((m) => <option key={m} value={m}>{m}</option>)}
          </Select>
        </div>
      </div>
      <div>
        <Label htmlFor={`${id}-key`}>API key (optional)</Label>
        <Input id={`${id}-key`} type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)}
          placeholder={ai.hasApiKey ? 'Already set — leave blank to keep it' : "Leave blank to use the platform's key"} />
        <FieldHint>Only needed if this task should use a different key from the rest of the platform.</FieldHint>
      </div>
      {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
      <Button type="submit" size="md" loading={pending}>{submitLabel}</Button>
    </form>
  );
}

export function DocReadingAi() {
  const { ai } = useCrm();
  const [open, setOpen] = useState(false);
  const link = 'rounded text-[14px] text-site-ink2 underline underline-offset-2 hover:text-site-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/25';

  return (
    <Panel className="p-5">
      <PanelTitle sub="Reads CRM docs and drafts the mappings">Doc-reading AI</PanelTitle>
      <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-2">
        {ai.configured ? (
          <>
            <span className="inline-flex h-7 items-center rounded-full bg-site-ink/[.06] px-3 text-[14px] font-medium text-site-ink2">{ai.provider ? LLM_PROVIDER_LABELS[ai.provider] : 'AI'}</span>
            <span className="font-mono text-[14px] text-site-ink/80">{ai.model}</span>
            {ai.hasApiKey && <span className="inline-flex h-6 items-center rounded-full bg-site-mint px-2.5 text-[13px] font-medium text-site-ink2">Custom key</span>}
          </>
        ) : (
          <span className="text-[15px] text-site-ink/60">Not set up yet</span>
        )}
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <button type="button" className={`${link} ${ai.configured ? 'ml-auto' : ''}`}>{ai.configured ? 'Change' : 'Set up'}</button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="z-[60] w-[340px] max-w-[calc(100vw-24px)] rounded-[16px] border border-site-ink/[0.07] bg-white p-4 shadow-card-hover">
              <AiConfigForm onSaved={() => setOpen(false)} />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </Panel>
  );
}
