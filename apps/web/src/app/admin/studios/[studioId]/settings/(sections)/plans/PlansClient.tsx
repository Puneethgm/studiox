'use client';

// Settings → Plans: the plans this business sells to its customers (for example through the assistant), as a table.
// "Add plan" and "Edit" open a sheet; the row menu turns a plan on or off, or deletes it. Reads come from the server page;
// every write is a Server Action (./actions), and the table keeps its own copy so rows change without a reload.

import { Pencil, Plus, Power, Tag, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { cycleLabel } from '@/lib/billingCycles';
import { redirectToLoginFromHere } from '@/lib/sessionGuard';
import type { Plan } from '@/lib/types';
import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { deletePlan, updatePlan, type PlanInput, type PlanResult } from './actions';
import { formatPrice, sentence } from './format';
import { PlanSheet } from './PlanSheet';

// Same columns in the header and every row. Below 1024px a row is a small stack: name, status and menu, then the price.
const COLS = 'lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(0,1.2fr)_88px_40px]';

// How many of which unit one charge covers, so a price reads "USD 29.00 / month" or "USD 480.00 / 2 weeks".
const EVERY: Record<string, [number, string]> = {
  daily: [1, 'day'], weekly: [1, 'week'], biweekly: [2, 'week'], every_4_weeks: [4, 'week'], every_6_weeks: [6, 'week'],
  monthly: [1, 'month'], every_2_months: [2, 'month'], quarterly: [3, 'month'], semi_annually: [6, 'month'], yearly: [1, 'year'],
};
function per(p: Plan): string {
  if (p.billingCycle === 'one_time') return '';
  const [n, unit]: [number, string] = p.billingCycle === 'custom' ? [p.billingIntervalCount > 0 ? p.billingIntervalCount : 1, p.billingInterval || 'month'] : EVERY[p.billingCycle] ?? [1, 'month'];
  return ` / ${n === 1 ? unit : `${n} ${unit}s`}`;
}

export function PlansClient({ studioId, currency, initial }: { studioId: string; currency: string; initial: Plan[] }) {
  const router = useRouter();
  const [plans, setPlans] = useState(initial);
  const [sheet, setSheet] = useState<{ plan: Plan | null } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Show a failed action under the section header; a dead session goes to sign-in instead. */
  function failed(res: Extract<PlanResult, { ok: false }>, fallback: string) {
    if (res.code === 'unauthorized') { redirectToLoginFromHere(); return; }
    setError(res.error && !/^HTTP \d+$/.test(res.error) ? res.error : fallback);
  }

  async function toggle(plan: Plan) {
    setBusyId(plan.id);
    setError(null);
    const res = await updatePlan(studioId, plan.id, { isActive: !plan.isActive });
    setBusyId(null);
    if (!res.ok) return failed(res, `Couldn’t turn ${plan.planName} ${plan.isActive ? 'off' : 'on'}. Try again.`);
    setPlans((ps) => ps.map((p) => (p.id === plan.id ? { ...p, isActive: !plan.isActive } : p)));
    toast(`${plan.planName} turned ${plan.isActive ? 'off' : 'on'}`);
  }

  async function remove(plan: Plan) {
    const ok = await confirmDialog({
      title: `Delete the “${plan.planName}” plan?`,
      message: 'Customers can no longer choose it. This can’t be undone.',
      confirmLabel: 'Delete plan', tone: 'danger', destructive: true,
    });
    if (!ok) return;
    setBusyId(plan.id);
    setError(null);
    const res = await deletePlan(studioId, plan.id);
    setBusyId(null);
    if (!res.ok) return failed(res, `Couldn’t delete ${plan.planName}. Try again.`);
    setPlans((ps) => ps.filter((p) => p.id !== plan.id));
    toast(`${plan.planName} deleted`);
  }

  function saved(plan: Plan | null, input: PlanInput) {
    const editing = sheet?.plan;
    if (editing) setPlans((ps) => ps.map((p) => (p.id === editing.id ? { ...p, ...input, ...(plan ?? {}) } : p)));
    else if (plan) setPlans((ps) => [...ps, plan]);
    else router.refresh(); // created, but the API didn't send the plan back: reload the list
    setError(null);
  }

  return (
    <>
      <SectionHeader
        title="Plans"
        right={<Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSheet({ plan: null })}>Add plan</Button>}
      >
        Plans customers can buy, for example through the assistant.
      </SectionHeader>

      <Card noPadding>
        {error && <p role="alert" className="border-b border-[var(--border-default)] px-4 py-3 text-[14px] font-medium text-red-600 dark:text-red-400">{error}</p>}
        {plans.length === 0 ? (
          <EmptyState
            icon={<Tag />}
            title="No plans yet"
            description="Add a plan customers can buy, for example through the assistant."
            action={<Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSheet({ plan: null })}>Add plan</Button>}
          />
        ) : (
          <div role="table" aria-label="Plans" aria-rowcount={plans.length + 1}>
            <div role="row" className={cn('hidden gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-[var(--text-secondary)] lg:grid', COLS)}>
              <span role="columnheader">Name</span>
              <span role="columnheader">Price</span>
              <span role="columnheader">Repeats</span>
              <span role="columnheader">Status</span>
              <span role="columnheader" className="sr-only">Actions</span>
            </div>
            <div role="rowgroup">
              {plans.map((p) => {
                const items: MenuItem[] = [
                  { key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => setSheet({ plan: p }) },
                  { key: 'toggle', label: p.isActive ? 'Turn off' : 'Turn on', icon: <Power />, disabled: busyId === p.id, onSelect: () => void toggle(p) },
                  { key: 'sep', separator: true },
                  { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', disabled: busyId === p.id, onSelect: () => void remove(p) },
                ];
                return (
                  <div
                    key={p.id} role="row"
                    className={cn('grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--border-default)] px-4 py-3 text-[15px] last:border-b-0 lg:min-h-[56px] lg:gap-x-4 lg:py-2', COLS)}
                  >
                    <div role="cell" className="order-1 min-w-0 lg:order-none">
                      <span className="block truncate text-[15px] font-medium text-[var(--text-primary)]">{p.planName}</span>
                      <span className="block text-[14px] text-[var(--text-secondary)]">{p.features.length === 0 ? 'No features listed' : `${p.features.length} ${p.features.length === 1 ? 'feature' : 'features'}`}</span>
                    </div>
                    <div role="cell" className="order-4 col-span-3 tabular-nums text-[var(--text-primary)] lg:order-none lg:col-span-1">
                      {formatPrice(p.priceSgd, currency)}<span className="text-[var(--text-secondary)]">{per(p)}</span>
                    </div>
                    <div role="cell" className="hidden text-[var(--text-primary)] lg:block">{sentence(cycleLabel(p.billingCycle, p.billingInterval, p.billingIntervalCount))}</div>
                    <div role="cell" className="order-2 lg:order-none">
                      <Badge tone={p.isActive ? 'mint' : 'neutral'} size="md">{p.isActive ? 'Active' : 'Off'}</Badge>
                    </div>
                    <div role="cell" className="order-3 flex justify-end lg:order-none">
                      <Menu label={`Actions for ${p.planName}`} items={items} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {sheet && <PlanSheet studioId={studioId} currency={currency} plan={sheet.plan} onClose={() => setSheet(null)} onSaved={saved} />}
    </>
  );
}
