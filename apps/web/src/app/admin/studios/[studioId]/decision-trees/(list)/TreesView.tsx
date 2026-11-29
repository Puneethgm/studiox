'use client';

// The Trees tab: every decision tree of the business in one table. The whole row opens the tree's editor (a stretched link in the
// first cell, so Enter works too); the ⋯ menu holds the actions the API supports (the same PATCH and DELETE the editor sends).
// Not offered, because the API has no call for them: Rename (the editor never changes a name) and Duplicate. "Steps" shows only
// while the list rows carry their nodes (the API has no separate count). Text is 15–16px, like the Campaigns and Leads tables.
// Below 1024px each row is a small stacked item; 1024–1279px drops Steps and Last edited.
import { ArrowRight, Check, Network, Pause, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { HEADER_CLASS, ROW_CLASS } from '@/app/admin/campaigns/parts';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Pagination } from '@/components/ui/Pagination';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/datetime';
import { mockSeedTrees } from '@/lib/mock/businessDecisionTrees';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { DecisionTree } from '@/lib/types';
import { deleteTree, setTreeActive } from './actions';
import { countNodes, sortTrees, usedFor } from './logic';
import { NewTreeButton } from './NewTreeButton';

const PAGE_SIZE = 25;

// Cell order in the DOM = column order: Tree, Status, Used for, [Steps], Last edited, actions.
const COLS_LG = 'lg:max-xl:grid-cols-[minmax(0,2fr)_104px_minmax(0,3fr)_44px]';
const COLS_XL_STEPS = 'xl:grid-cols-[minmax(0,2fr)_104px_minmax(0,3fr)_80px_128px_44px]';
const COLS_XL_PLAIN = 'xl:grid-cols-[minmax(0,2fr)_104px_minmax(0,3fr)_128px_44px]';

export function TreesView({ studioId, trees }: { studioId: string; trees: DecisionTree[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const rows = useMemo(() => sortTrees(trees), [trees]);
  const showSteps = rows.some((t) => Array.isArray(t.nodes));
  const cols = cn(COLS_LG, showSteps ? COLS_XL_STEPS : COLS_XL_PLAIN);

  // Demo: the tree editor (screen 29) reads in the browser, so the browser's copy follows the list the server just sent.
  useEffect(() => { if (isMockMode()) mockSeedTrees(studioId, trees); }, [studioId, trees]);

  const lastPage = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const wanted = Math.floor(Number(sp.get('page')));
  const page = Math.min(Number.isFinite(wanted) && wanted >= 1 ? wanted : 1, lastPage);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function setActive(t: DecisionTree, isActive: boolean) {
    setBusy(t.id);
    try {
      const r = await setTreeActive(studioId, t.id, isActive);
      if (!r.ok) { toast(r.error || `Couldn’t update “${t.name}”. Try again.`, 'error'); return; }
      toast(isActive ? `“${t.name}” is now active` : `“${t.name}” is now a draft`);
      router.refresh();
    } catch {
      toast(`Couldn’t update “${t.name}”. Try again.`, 'error');
    } finally { setBusy(null); }
  }

  async function remove(t: DecisionTree) {
    const ok = await confirmDialog({
      title: `Delete “${t.name}”?`,
      message: t.isActive ? 'This can’t be undone. It is your active tree, so the assistant stops using it.' : 'This can’t be undone.',
      confirmLabel: 'Delete tree', tone: 'danger', destructive: true, icon: Trash2,
    });
    if (!ok) return;
    setBusy(t.id);
    try {
      const r = await deleteTree(studioId, t.id);
      if (!r.ok) { toast(r.error || `Couldn’t delete “${t.name}”. Try again.`, 'error'); return; }
      toast(`Deleted “${t.name}”`);
      router.refresh();
    } catch {
      toast(`Couldn’t delete “${t.name}”. Try again.`, 'error');
    } finally { setBusy(null); }
  }

  return (
    <div className="space-y-4">
      <HeaderActions><NewTreeButton studioId={studioId} iconOnlyOnPhones /></HeaderActions>

      <p className="px-2 text-[14px] leading-5 text-site-ink/70">Branching reply flows the assistant follows for leads at certain stages. One tree can be active at a time.</p>

      <Card noPadding>
        {rows.length === 0 ? (
          <EmptyState
            icon={<SiteIcon icon={Network} className="h-9 w-9 dark:text-zinc-100" />}
            title="No decision trees yet."
            description="Create one to guide how the assistant replies."
            action={<NewTreeButton studioId={studioId} variant="secondary" />}
          />
        ) : (
          <>
            <div role="table" aria-label="Decision trees" aria-rowcount={rows.length + 1}>
              <div role="row" className={cn(HEADER_CLASS, cols)}>
                <span role="columnheader">Tree</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Used for</span>
                {showSteps && <span role="columnheader" className="hidden text-right xl:block">Steps</span>}
                <span role="columnheader" className="hidden xl:block">Last edited</span>
                <span role="columnheader" className="sr-only">Actions</span>
              </div>
              <div role="rowgroup">
                {shown.map((t) => (
                  <Row
                    key={t.id} tree={t} studioId={studioId} cols={cols} showSteps={showSteps} busy={busy === t.id}
                    onSetActive={(on) => void setActive(t, on)} onDelete={() => void remove(t)}
                  />
                ))}
              </div>
            </div>
            <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={rows.length} pageSize={PAGE_SIZE} page={page} /></div>
          </>
        )}
      </Card>
    </div>
  );
}

function Row({ tree, studioId, cols, showSteps, busy, onSetActive, onDelete }: {
  tree: DecisionTree; studioId: string; cols: string; showSteps: boolean; busy: boolean;
  onSetActive: (on: boolean) => void; onDelete: () => void;
}) {
  const href = `/admin/studios/${studioId}/decision-trees/${tree.id}`;
  const used = usedFor(tree.targetStatuses);
  const steps = countNodes(tree.nodes);
  const edited = formatDate(tree.updatedAt || tree.createdAt);
  const name = tree.name || 'Untitled tree';

  // The menu hands focus back to its button as it closes; acting a tick later lets that happen first (same as the Channels and Leads menus).
  const later = (fn: () => void) => () => { setTimeout(fn, 60); };
  const items: MenuItem[] = [
    { key: 'open', label: 'Open', icon: <ArrowRight />, href },
    tree.isActive
      ? { key: 'draft', label: 'Make draft', icon: <Pause />, onSelect: later(() => onSetActive(false)) }
      : { key: 'activate', label: 'Make active', icon: <Check />, onSelect: later(() => onSetActive(true)) },
    { key: 'sep', separator: true },
    { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', onSelect: later(onDelete) },
  ];

  return (
    <div role="row" aria-busy={busy || undefined} className={cn(ROW_CLASS, 'relative grid-cols-[minmax(0,1fr)_auto_auto] focus-within:bg-site-ink/[.03]', cols, busy && 'pointer-events-none opacity-60')}>
      <div role="cell" className="order-1 flex min-w-0 items-center gap-2.5 lg:order-none">
        <Network aria-hidden="true" className="h-4 w-4 shrink-0 text-site-ink/55" />
        <Link href={href} className="min-w-0 rounded text-[16px] font-medium leading-6 text-site-ink2 outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline">
          <Tooltip label={name}><span className="relative z-10 block truncate">{name}</span></Tooltip>
        </Link>
      </div>

      <div role="cell" className="order-2 justify-self-end lg:order-none lg:justify-self-start">
        <Badge tone={tree.isActive ? 'mint' : 'neutral'} className="h-6 px-3 text-[13px]">{tree.isActive ? 'Active' : 'Draft'}</Badge>
      </div>

      <div role="cell" className="order-4 col-span-3 min-w-0 lg:order-none lg:col-span-1">
        {used.all ? (
          <span className="text-[15px] text-site-ink/60">All leads</span>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {used.shown.map((l, i) => <Badge key={`${l}-${i}`} tone="sand" className="h-6 px-2.5 text-[13px]">{l}</Badge>)}
            {used.more.length > 0 && (
              <Tooltip label={used.more.join(', ')}>
                <span className="relative z-10 inline-flex"><Badge tone="sand" className="h-6 px-2.5 text-[13px]">+{used.more.length}</Badge></span>
              </Tooltip>
            )}
          </div>
        )}
      </div>

      {showSteps && <div role="cell" className="hidden text-right text-[16px] tabular-nums text-site-ink2 xl:block">{steps ?? <span aria-label="Unknown" className="text-site-ink/45">—</span>}</div>}
      <div role="cell" className="hidden whitespace-nowrap text-[15px] text-site-ink/70 xl:block">{edited}</div>

      <p role="cell" className="order-5 col-span-3 text-[14px] text-site-ink/60 lg:hidden">
        {showSteps && steps !== null && <>{steps} {steps === 1 ? 'step' : 'steps'} · </>}Edited {edited}
      </p>

      <div role="cell" className="relative z-10 order-3 flex justify-end lg:order-none">
        <Menu label={`Actions for ${name}`} items={items} className="[&>svg]:h-[18px] [&>svg]:w-[18px]" />
      </div>
    </div>
  );
}
