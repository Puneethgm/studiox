'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { toast } from '@/components/ui/toast';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/cn';
import { setAIAlertThresholds } from '../ai-provider-actions';
import { LoadBox } from '../LoadBox';
import { useDiscardGuard } from '../useDiscardGuard';
import { budgetMeter, fieldErrors, isDirty, money, noteSentence, toThresholds, toValues, type Spend, type Thresholds, type Values } from './logic';
import { useTodaySpend } from './useTodaySpend';

const SAVE_FAILED = 'Couldn’t save the thresholds. Try again.';
const unit = 'shrink-0 text-[14px] font-medium text-[var(--text-secondary)]';

/** One threshold: its label, the value set large, then whatever live reading it has, with the caption at the foot. */
function Tile({ label, value, onChange, onBlur, error, inputMode, prefix, suffix, meter, caption, disabled }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  error: string | null;
  inputMode: 'decimal' | 'numeric';
  prefix?: string;
  suffix?: string;
  meter?: ReactNode;
  caption?: ReactNode;
  disabled: boolean;
}) {
  const id = useId();
  const sign = prefix ?? suffix;
  return (
    <div className="flex min-w-0 flex-col rounded-[14px] border border-[var(--border-default)] bg-white p-4 shadow-card dark:bg-zinc-900">
      <label htmlFor={id} className="text-[14px] leading-5 text-[var(--text-secondary)]">{label}</label>
      <TextField
        id={id}
        fieldSize="dense"
        inputMode={inputMode}
        autoComplete="off"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        invalid={!!error}
        aria-describedby={[error ? `${id}-error` : '', sign ? `${id}-unit` : ''].filter(Boolean).join(' ') || undefined}
        shellClassName="mt-2"
        className={cn('w-full text-[20px] font-semibold leading-none tabular-nums text-site-ink2 dark:text-white', prefix ? 'pl-1' : 'pl-3', suffix && 'pr-1')}
        prefix={prefix && <span id={`${id}-unit`} className="pl-3 text-[20px] font-semibold text-site-ink2 dark:text-white">{prefix}</span>}
        suffix={suffix && <span id={`${id}-unit`} className={cn(unit, 'pr-3')}>{suffix}</span>}
      />
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] font-medium leading-4 text-red-600 dark:text-red-400">{error}</p>}
      {meter}
      {caption && <p className="mt-auto pt-3 text-[13px] leading-4 text-[var(--text-secondary)]">{caption}</p>}
    </div>
  );
}

/** Today's spend against the budget being typed: mint, rose once it's over, with an ink tick where the budget is. */
function BudgetBar({ spend, budget }: { spend: Spend; budget: number }) {
  const { ratio, over } = budgetMeter(spend.usd, budget);
  return (
    <div
      role="progressbar"
      aria-label="Today’s spend against the daily budget"
      aria-valuemin={0}
      aria-valuemax={budget}
      aria-valuenow={Math.min(spend.usd, budget)}
      aria-valuetext={`${formatMoney(spend.usd, { approx: spend.approx })} of ${money(budget)}${over ? ', over budget' : ''}`}
      data-over={over || undefined}
      className="relative mt-4 h-1.5 rounded-full bg-zinc-100 dark:bg-white/10"
    >
      <span className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 motion-reduce:transition-none', over ? 'bg-site-pulse' : 'bg-site-green')} style={{ width: `${ratio * 100}%` }} />
      <span aria-hidden="true" className="absolute -top-[5px] right-0 h-4 w-0.5 rounded-full bg-site-ink2 dark:bg-white" />
    </div>
  );
}

export function ThresholdsCard({ initial, spendQuery }: { initial: Thresholds | null; /** Demo scenario for today's spend; '' otherwise. */ spendQuery: string }) {
  const [saved, setSaved] = useState<Values>(() => toValues(initial));
  const [v, setV] = useState<Values>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const spend = useTodaySpend(spendQuery);

  const errors = fieldErrors(v);
  const invalid = !!(errors.pct || errors.mins || errors.budget);
  const dirty = isDirty(saved, v);
  useDiscardGuard(dirty);

  if (!initial) return <LoadBox message="Couldn’t load the thresholds. Try again." />;

  const set = (k: keyof Values) => (value: string) => { setV((p) => ({ ...p, [k]: value })); setError(null); };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty || invalid || saving) { form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus(); return; }
    const next = toThresholds(v);
    setSaving(true);
    setError(null);
    try {
      const res = await setAIAlertThresholds(next);
      if (!res.ok) { setError(!res.error || /^HTTP \d+$/.test(res.error) ? SAVE_FAILED : res.error); return; }
      const now = toValues(next);
      setSaved(now);
      setV(now);
      toast('Thresholds saved');
    } catch {
      setError(SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={form} onSubmit={onSubmit} noValidate aria-label="Alert thresholds" className="[container-type:inline-size]">
      <div className="grid grid-cols-1 gap-4 [@container(min-width:450px)]:grid-cols-3">
        {/* No live reading here: the LLM monitor's numbers are daily totals, so "now, in the last N minutes" isn't known. */}
        <Tile label="Failure rate" suffix="%" inputMode="decimal" value={v.pct} onChange={set('pct')} error={errors.pct} disabled={saving} />
        <Tile label="Within" suffix="minutes" inputMode="numeric" value={v.mins} onChange={set('mins')} error={errors.mins} disabled={saving}
          caption="The window used to measure failures" />
        <Tile label="Daily budget" prefix="$" inputMode="decimal" value={v.budget} onChange={set('budget')} error={errors.budget} disabled={saving}
          onBlur={() => !errors.budget && setV((p) => ({ ...p, budget: Number(p.budget).toFixed(2) }))}
          // The space is held while today's spend loads, so nothing jumps; it closes if the number can't be had.
          meter={spend === undefined ? <div className="mt-4 h-1.5" /> : spend && !errors.budget ? <BudgetBar spend={spend} budget={Number(v.budget)} /> : null}
          caption={spend === undefined ? ' ' : spend ? <span className="tabular-nums">Spent today {formatMoney(spend.usd, { approx: spend.approx })}</span> : undefined} />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-[12px] bg-[#F7F3EC] px-4 py-3 dark:bg-white/5">
        <div className="min-w-0 flex-1 basis-[300px]">
          <p className="text-[14px] leading-5 text-[var(--text-primary)]">{noteSentence(v)}</p>
          <p className="text-[13px] leading-5 text-[var(--text-secondary)]">Always on: all providers failing, a provider key failing.</p>
        </div>
        <div className="ml-auto flex flex-col items-end gap-1.5">
          {error && <p role="alert" className="max-w-[320px] text-right text-[13px] font-medium leading-4 text-rose-700 dark:text-rose-300">{error}</p>}
          <Button type="submit" disabled={!dirty || invalid} loading={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </form>
  );
}
