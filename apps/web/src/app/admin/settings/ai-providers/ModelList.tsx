'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { FieldError, FieldHint } from '@/components/ui/Label';
import { Switch } from '@/components/ui/Switch';
import {
  addAndTestPlatformAIModel,
  deletePlatformAIModel,
  reorderPlatformAIModels,
  setPlatformAIModelEnabled,
  type AIModel,
  type AIProvider,
  type AIProviderConfig,
} from '../ai-provider-actions';
import { OrderChip } from './ProviderBits';
import { since, tipText } from './providerState';

export type UpdateProvider = (provider: AIProvider, fn: (c: AIProviderConfig) => AIProviderConfig) => void;

const errorText = 'text-[13px] font-medium text-red-600 dark:text-red-400';

/** A model's last live test: green "Passed 2h ago", red "Failed test" (the error in a tooltip) or a quiet "Not tested". */
function Health({ model }: { model: AIModel }) {
  if (model.lastTestOk === true) {
    return <span suppressHydrationWarning className="truncate text-[13px] text-emerald-600 dark:text-emerald-400">{`Passed ${since(model.lastTestedAt)}`.trim()}</span>;
  }
  if (model.lastTestOk === false) {
    return <span data-tip={tipText('Last test failed', model.lastTestError || 'No error text was returned.')} className="truncate text-[13px] text-red-600 dark:text-red-400">Failed test</span>;
  }
  return <span className="truncate text-[13px] text-[var(--text-secondary)]">Not tested</span>;
}

/** The models of one provider: tried top to bottom, each with on/off, health, move and remove; plus "add a model name". */
export function ModelList({ provider, config, update }: { provider: AIProvider; config: AIProviderConfig; update: UpdateProvider }) {
  const saved = config.models.filter((m) => m.id);
  const [busy, setBusy] = useState<string | null>(null); // model name mid-request: every row waits for it
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');

  /** Runs one row's request; the job returns an error message to show under that row. */
  async function run(modelName: string, job: () => Promise<string | undefined>) {
    setBusy(modelName);
    setErrors((e) => ({ ...e, [modelName]: '' }));
    try {
      const err = await job();
      if (err) setErrors((e) => ({ ...e, [modelName]: err }));
    } finally {
      setBusy(null);
    }
  }

  // A model that was just added or switched on passed a live test, so its health is known without a refetch.
  const upsert = (m: AIModel) =>
    update(provider, (c) => ({
      ...c,
      models: [...c.models.filter((x) => x.modelName !== m.modelName), { ...m, isDefault: false, lastTestOk: true, lastTestedAt: new Date().toISOString(), lastTestError: undefined }],
    }));

  const toggle = (m: AIModel, enabled: boolean) =>
    run(m.modelName, async () => {
      if (!m.id) {
        // A default model has no saved row: switching it on tests it for real and saves it (off needs nothing).
        if (!enabled) return undefined;
        const r = await addAndTestPlatformAIModel(provider, m.modelName);
        if (!r.ok) return r.details?.apiKey || r.error;
        upsert(r.model);
        return undefined;
      }
      const r = await setPlatformAIModelEnabled(m.id, enabled);
      if (!r.ok) return r.error;
      update(provider, (c) => ({ ...c, models: c.models.map((x) => (x.id === m.id ? { ...x, enabled } : x)) }));
      return undefined;
    });

  const move = (m: AIModel, dir: -1 | 1) =>
    run(m.modelName, async () => {
      const i = saved.findIndex((x) => x.id === m.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= saved.length) return undefined;
      const order = [...saved];
      [order[i], order[j]] = [order[j]!, order[i]!];
      const r = await reorderPlatformAIModels(provider, order.map((x) => x.id!));
      if (!r.ok) return r.error;
      update(provider, (c) => ({ ...c, models: [...order, ...c.models.filter((x) => !x.id)] }));
      return undefined;
    });

  async function remove(m: AIModel) {
    if (!m.id) return;
    const ok = await confirmDialog({ title: `Remove ${m.modelName}?`, message: 'You can add it again later.', confirmLabel: 'Remove', tone: 'danger', destructive: true });
    if (!ok) return;
    await run(m.modelName, async () => {
      const r = await deletePlatformAIModel(m.id!);
      if (!r.ok) return r.error;
      update(provider, (c) => ({ ...c, models: c.models.filter((x) => x.id !== m.id) }));
      return undefined;
    });
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const modelName = name.trim();
    if (!modelName || adding) return;
    setAddError('');
    setAdding(true);
    try {
      const r = await addAndTestPlatformAIModel(provider, modelName);
      if (!r.ok) return setAddError(r.error);
      upsert(r.model);
      setName('');
    } finally {
      setAdding(false);
    }
  }

  const anyBusy = busy !== null;
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-[14px] font-medium text-[var(--text-primary)]">Models</h4>
        {saved.length > 1 && <span className="text-[13px] text-[var(--text-secondary)]">Tried top to bottom</span>}
      </div>
      {provider === 'gemini' && (
        <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          Gemini&apos;s first model also handles intent detection, search expansion and knowledge-base ranking.
        </p>
      )}

      {config.models.length === 0 ? (
        <p className="mt-2 text-[14px] text-[var(--text-secondary)]">No models yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
          {saved.length > 0
            ? saved.map((m, i) => (
                <li
                  key={m.id}
                  className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 md:min-h-12 md:grid-cols-[24px_minmax(0,1fr)_40px_136px_auto] md:py-1.5"
                >
                  <OrderChip n={i + 1} />
                  <span data-tip={m.modelName} className="col-start-2 row-start-1 truncate font-mono text-[13px] text-[var(--text-primary)] md:col-auto md:row-auto">
                    {m.modelName}
                  </span>
                  <div className="col-span-2 col-start-2 row-start-2 flex min-w-0 items-center gap-3 md:contents">
                    <Switch checked={m.enabled} onChange={(on) => toggle(m, on)} label={`Use ${m.modelName}`} loading={busy === m.modelName} disabled={anyBusy} />
                    <Health model={m} />
                  </div>
                  <div className="col-start-3 row-start-1 flex items-center md:col-auto md:row-auto">
                    {saved.length > 1 && (
                      <>
                        <IconButton label={`Move ${m.modelName} up`} disabled={anyBusy || i === 0} onClick={() => move(m, -1)}><ArrowUp /></IconButton>
                        <IconButton label={`Move ${m.modelName} down`} disabled={anyBusy || i === saved.length - 1} onClick={() => move(m, 1)}><ArrowDown /></IconButton>
                      </>
                    )}
                    <IconButton tone="danger" label={`Remove ${m.modelName}`} disabled={anyBusy} onClick={() => remove(m)}><Trash2 /></IconButton>
                  </div>
                  {errors[m.modelName] && <p role="alert" className={`col-span-full pl-9 ${errorText}`}>{errors[m.modelName]}</p>}
                </li>
              ))
            : config.models.map((m) => (
                <li key={m.modelName} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 py-2 md:min-h-12">
                  <span data-tip={m.modelName} className="truncate font-mono text-[13px] text-[var(--text-primary)]">{m.modelName}</span>
                  <Badge>Default</Badge>
                  <Switch checked={m.enabled} onChange={(on) => toggle(m, on)} label={`Use ${m.modelName}`} loading={busy === m.modelName} disabled={anyBusy} />
                  {errors[m.modelName] && <p role="alert" className={`col-span-full ${errorText}`}>{errors[m.modelName]}</p>}
                </li>
              ))}
        </ul>
      )}

      <form onSubmit={add} className="mt-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Input
            fieldSize="dense"
            aria-label="Add a model name"
            placeholder="Add a model name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!config.hasApiKey}
            invalid={!!addError}
            autoComplete="off"
            spellCheck={false}
            className="font-mono placeholder:font-sans"
          />
          <div role={addError ? 'alert' : undefined}><FieldError message={addError} /></div>
          {!config.hasApiKey && <FieldHint>Save an API key above before adding a model.</FieldHint>}
        </div>
        <Button type="submit" loading={adding} disabled={!name.trim() || !config.hasApiKey}>Add</Button>
      </form>
    </section>
  );
}
