'use client';

import { useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ChartTips } from '@/app/admin/studios/ChartTips';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { cn } from '@/lib/cn';
import { getPlatformAIModels, type AIProvider, type AIProviderConfig } from '../ai-provider-actions';
import { OrderChip, ProviderLogo, StatusPill } from './ProviderBits';
import { ProviderDetail } from './ProviderDetail';
import { emptyConfig, modelSummary, PROVIDERS, statusOf, toMap, type ProviderMap, type ProviderMeta } from './providerState';

/** The provider list and, under it, the open provider. The open one lives in the URL (`?provider=gemini`). */
export function ProvidersClient({ initial, loadError, initialOpen }: { initial: AIProviderConfig[]; loadError?: string; initialOpen: AIProvider }) {
  const router = useRouter();
  if (loadError) {
    return (
      <Card>
        <ErrorState compact title="AI providers didn’t load" error={new Error(loadError)} onRetry={() => router.refresh()} />
      </Card>
    );
  }
  return <Providers initial={initial} initialOpen={initialOpen} />;
}

function Providers({ initial, initialOpen }: { initial: AIProviderConfig[]; initialOpen: AIProvider }) {
  const router = useRouter();
  const pathname = usePathname();
  const [byId, setById] = useState<ProviderMap>(() => toMap(initial));
  const [open, setOpen] = useState(initialOpen);
  const detail = useRef<HTMLDivElement>(null);

  const update = (id: AIProvider, fn: (c: AIProviderConfig) => AIProviderConfig) =>
    setById((prev) => ({ ...prev, [id]: fn(prev[id] ?? emptyConfig(id)) }));

  async function refetch() {
    const r = await getPlatformAIModels();
    if (r.ok) setById(toMap(r.providers));
  }

  function select(id: AIProvider) {
    setOpen(id);
    router.replace(`${pathname}?provider=${id}`, { scroll: false });
    requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }

  const meta = PROVIDERS.find((p) => p.id === open) ?? PROVIDERS[0]!;
  return (
    <ChartTips className="space-y-4">
      <Card noPadding>
        <ul className="divide-y divide-[var(--border-default)]">
          {PROVIDERS.map((p, i) => (
            <ProviderRow key={p.id} n={i + 1} meta={p} config={byId[p.id]} isOpen={p.id === open} onSelect={() => select(p.id)} />
          ))}
        </ul>
      </Card>
      <div ref={detail} id="provider-detail" className="scroll-mt-4">
        <ProviderDetail key={meta.id} meta={meta} config={byId[meta.id]} update={update} refetch={refetch} />
      </div>
    </ChartTips>
  );
}

function ProviderRow({ n, meta, config, isOpen, onSelect }: { n: number; meta: ProviderMeta; config?: AIProviderConfig; isOpen: boolean; onSelect: () => void }) {
  const hasKey = !!config?.hasApiKey;
  const summary = modelSummary(config);
  return (
    <li
      className={cn(
        'grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-6',
        'min-[1200px]:min-h-16 min-[1200px]:grid-cols-[24px_minmax(120px,1fr)_96px_minmax(130px,1fr)_minmax(0,1.5fr)_auto] min-[1200px]:gap-x-4 min-[1200px]:py-0',
        isOpen && 'bg-zinc-50/70 dark:bg-white/[.03]',
      )}
    >
      <OrderChip n={n} />
      <span className="flex min-w-0 items-center gap-2.5">
        <ProviderLogo provider={meta.id} />
        <span className="truncate text-[15px] font-medium text-[var(--text-primary)]">{meta.label}</span>
      </span>
      <div className="col-span-2 col-start-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 min-[1200px]:contents">
        <StatusPill status={statusOf(config)} className="min-[1200px]:justify-self-start" />
        <span className="text-[14px] text-[var(--text-secondary)]">{hasKey ? (config?.keySuffix ? `Key ends in ${config.keySuffix}` : 'Key saved') : '—'}</span>
        <span className="min-w-0 max-w-full truncate font-mono text-[13px] text-[var(--text-primary)]">
          {summary ? (
            <>
              {summary.name}
              {summary.extra && <span className="ml-1.5 font-sans text-[var(--text-secondary)]">{summary.extra}</span>}
            </>
          ) : (
            <span className="font-sans text-[var(--text-secondary)]">—</span>
          )}
        </span>
      </div>
      <Button
        variant={hasKey ? 'secondary' : 'primary'}
        className="col-start-3 row-start-1 min-[1200px]:col-auto min-[1200px]:row-auto"
        aria-expanded={isOpen}
        aria-controls="provider-detail"
        aria-label={`${hasKey ? 'Manage' : 'Add key for'} ${meta.label}`}
        onClick={onSelect}
      >
        {hasKey ? 'Manage' : 'Add key'}
      </Button>
    </li>
  );
}
