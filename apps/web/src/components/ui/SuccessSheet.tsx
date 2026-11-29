'use client';

import { AlertCircle, ArrowRight, Check, Loader2, Plus, RotateCw } from 'lucide-react';
import { Dialog } from './Dialog';
import { cn } from '@/lib/cn';
import { Button } from './Button';

export type StepStatus = 'done' | 'running' | 'failed';
export interface SuccessStep {
  key: string;
  label: string;
  status: StepStatus;
  error?: string;
  onRetry?: () => void;
}

/** Shown after a business is created: its logo tile, a per-step checklist (failed follow-ups can be retried). */
export function SuccessSheet({
  open,
  name,
  brandColor,
  logo,
  steps,
  onOpen,
  onAddAnother,
}: {
  open: boolean;
  name: string;
  brandColor: string;
  logo: React.ReactNode;
  steps: SuccessStep[];
  onOpen: () => void;
  onAddAnother: () => void;
}) {
  const busy = steps.some((s) => s.status === 'running');
  return (
    // Esc / backdrop don't dismiss: the business exists now, so the only ways on are "Open" or "Add another".
    <Dialog open={open} onClose={() => {}} widthClassName="max-w-[440px]">
      <div className="p-7">
        <div className="flex items-center gap-4">
          <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-[18px] text-[20px] font-semibold text-white shadow-lg ring-4 ring-white transition-colors duration-300" style={{ background: brandColor }}>
            {logo}
          </span>
          <div className="min-w-0">
            <span className="inline-flex rounded-full bg-site-mint px-2.5 py-0.5 text-[12px] font-medium text-site-ink2">New</span>
            <h2 className="mt-1.5 truncate font-display text-[28px] font-normal leading-tight tracking-[-0.02em] text-[var(--text-primary)]">{name}</h2>
          </div>
        </div>

        <ul className="mt-6 space-y-2.5">
          {steps.map((s) => (
            <li key={s.key} className={cn('flex items-start gap-3 rounded-xl px-3 py-2.5 text-[14px]', s.status === 'failed' ? 'bg-red-50 dark:bg-red-500/10' : 'bg-[var(--bg-page)] dark:bg-white/5')}>
              {s.status === 'done' && <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Check className="h-3 w-3" strokeWidth={3} /></span>}
              {s.status === 'running' && <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[var(--text-secondary)]" />}
              {s.status === 'failed' && <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />}
              <span className="min-w-0 flex-1">
                <span className={cn('block', s.status === 'failed' ? 'text-red-700 dark:text-red-300' : 'text-[var(--text-primary)]')}>{s.label}</span>
                {s.status === 'failed' && s.error && <span className="mt-0.5 block text-[13px] text-red-600/90">{s.error}</span>}
              </span>
              {s.status === 'failed' && s.onRetry && (
                <Button variant="outline" size="sm" onClick={s.onRetry} leftIcon={<RotateCw className="h-3 w-3" />} className="shrink-0 !border-red-200 !text-red-700 hover:!bg-red-50">
                  Retry
                </Button>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-7 flex flex-wrap items-center justify-end gap-2">
          <Button variant="glass" onClick={onAddAnother} disabled={busy} leftIcon={<Plus className="h-4 w-4" />}>
            Add another
          </Button>
          <Button onClick={onOpen} disabled={busy} rightIcon={<ArrowRight className="h-4 w-4 shrink-0" />} className="max-w-full">
            <span className="truncate">Open {name}</span>
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
