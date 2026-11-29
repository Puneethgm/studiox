'use client';

// The decision tree editor (screen 29): a full-height canvas you can read, and one right-hand panel that is either the step form or
// the tester. Every save shows at once or says why not, and unsaved step edits are never dropped without asking.
import { Download, MoreHorizontal, Pencil, Play, Plus, Trash2, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HeaderActions } from '@/components/HeaderActions';
import { TopBarCrumb } from '@/components/TopBarCrumb';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { PlainConfirm } from '@/components/ui/PlainConfirm';
import { Switch } from '@/components/ui/Switch';
import { Tooltip } from '@/components/ui/Tooltip';
import { actionToast, toast, type ToastHandle } from '@/components/ui/toast';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { relativeLong } from '@/lib/datetime';
import { clearDraft, loadDraft } from '@/lib/sessionGuard';
import type { ConditionType, DecisionTree, NodeAction, SimulateResult, TreeNode } from '@/lib/types';
import { blockItems } from './blocks';
import { ImportDialog } from './ImportDialog';
import {
  findEntry, formFromNode, idsUnder, litPath, mapNodes, missingPositions, moveTargets, moveUnderPatches, newForm, positionOf, positionsOf,
  reorderPatches, startWho, statusLabel, tidyLayout, withPositions, type NodePatch, type Point, type StepForm,
} from './logic';
import { MoveUnderDialog, RenameDialog, RespondsToDialog } from './dialogs';
import { NodePanel, draftKey, type StepDraft, type StepTarget } from './NodePanel';
import { StartPill, type CanvasActions } from './nodes';
import { TestPanel, type TestState } from './TestPanel';
import { TreeCanvas } from './TreeCanvas';
import { CAN_RENAME, downloadSheet, treeApi } from './treeCalls';
import { askToDiscard, useUnsavedGuard } from './useUnsavedGuard';

type Panel = { type: 'node'; target: StepTarget } | { type: 'test' } | null;
const NONE: Set<string> = new Set();

/** Below 1024px the panels are a bottom sheet. */
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 1023.98px)');
    const read = () => setNarrow(q.matches);
    read();
    q.addEventListener('change', read);
    return () => q.removeEventListener('change', read);
  }, []);
  return narrow;
}

export function TreeEditor({ studioId, initialTree, superAdmin }: { studioId: string; initialTree: DecisionTree; superAdmin: boolean }) {
  const router = useRouter();
  const narrow = useNarrow();
  const listHref = `/admin/studios/${studioId}/decision-trees`;
  const treesPath = `/api/v1/studios/${studioId}/decision-trees`;
  const base = `${treesPath}/${initialTree.id}`;

  const [tree, setTree] = useState(initialTree);
  const treeRef = useRef(tree);
  treeRef.current = tree;
  const refresh = useCallback(async () => { const fresh = await treeApi<DecisionTree>(base); setTree(fresh); return fresh; }, [base]);
  const patchStep = useCallback((id: string, json: object) => treeApi(`${base}/nodes/${id}`, { method: 'PATCH', json }), [base]);
  const patchTree = useCallback(async (json: object) => { await treeApi(base, { method: 'PATCH', json }); await refresh(); }, [base, refresh]);

  // ───────── The panel ─────────
  const [panel, setPanel] = useState<Panel>(null);
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const setDirty = useCallback((next: boolean) => { dirtyRef.current = next; setDirtyState(next); }, []);
  const leaveOnPurpose = useUnsavedGuard(dirty);
  const keys = useRef(0);
  /** May the step form be left? Asks only when it holds edits. */
  const mayDrop = useCallback(async () => {
    if (!dirtyRef.current) return true;
    if (!(await askToDiscard())) return false;
    setDirty(false);
    return true;
  }, [setDirty]);

  const [test, setTest] = useState<TestState>({ message: '', stage: '', result: null });
  const [running, setRunning] = useState(false);
  const [highlightOff, setHighlightOff] = useState(false);
  const [focus, setFocus] = useState<{ id: string; key: number } | null>(null);
  const showing = panel?.type === 'test' && !highlightOff;
  const lit = useMemo(() => (showing ? litPath(test.result, tree.nodes) : NONE), [showing, test.result, tree.nodes]);
  const selectedId = panel?.type === 'node' ? panel.target.nodeId : null;

  const openStep = useCallback(async (id: string) => {
    const open = panelRef.current;
    if (open?.type === 'node' && open.target.nodeId === id) return;
    if (!(await mayDrop())) return;
    const e = findEntry(treeRef.current.nodes, id);
    if (!e) return;
    const form = formFromNode(e.node);
    setPanel({ type: 'node', target: { key: ++keys.current, nodeId: id, parentId: e.parentId, base: form, form } });
    // Dirtiness belongs to the form that's now open.
    setDirty(false);
    // The panel narrows the canvas: keep the step it is about in view.
    setFocus({ id, key: ++keys.current });
  }, [mayDrop, setDirty]);
  const panelRef = useRef(panel);
  panelRef.current = panel;

  const openNew = useCallback(async (parentId: string | null, action: NodeAction, condition?: ConditionType) => {
    if (!(await mayDrop())) return;
    const form = newForm(action, condition);
    setPanel({ type: 'node', target: { key: ++keys.current, nodeId: null, parentId, base: form, form } });
    setDirty(false);
  }, [mayDrop, setDirty]);

  const closePanel = useCallback(async () => {
    if (await mayDrop()) setPanel(null);
  }, [mayDrop]);

  async function toggleTest() {
    if (panel?.type === 'test') { setPanel(null); return; }
    if (!(await mayDrop())) return;
    setHighlightOff(false);
    setPanel({ type: 'test' });
  }

  // Escape closes the side panel (below 1024px the sheet handles its own). It looks first, before anything open on top has gone.
  useEffect(() => {
    if (!panel || narrow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) void closePanel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [panel, narrow, closePanel]);

  // A step form kept when the session died comes back (once).
  useEffect(() => {
    const kept = loadDraft<StepDraft>(draftKey(initialTree.id));
    if (!kept) return;
    clearDraft(draftKey(initialTree.id));
    if (kept.v !== 2) return;
    const e = kept.nodeId ? findEntry(initialTree.nodes, kept.nodeId) : undefined;
    if (kept.nodeId && !e) return;
    const saved = e ? formFromNode(e.node) : newForm(kept.form.action, kept.form.conditionType);
    setPanel({ type: 'node', target: { key: ++keys.current, nodeId: kept.nodeId, parentId: e ? e.parentId : kept.parentId, base: saved, form: kept.form } });
    toast('Restored your unsaved step edit from before you were logged out.');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a one-time rescue when the editor opens
  }, []);

  function stepSaved(fresh: DecisionTree | null, id: string | null, sent: StepForm) {
    if (fresh) setTree(fresh);
    setDirty(false);
    const isNew = panelRef.current?.type === 'node' && panelRef.current.target.nodeId === null;
    setPanel((p) => {
      if (p?.type !== 'node') return p;
      // The same form stays open (its AI marks with it), now editing the saved step.
      if (!id) return null;
      const parentId = findEntry((fresh ?? treeRef.current).nodes, id)?.parentId ?? p.target.parentId;
      return { type: 'node', target: { ...p.target, nodeId: id, parentId, base: sent, form: sent } };
    });
    if (isNew && id) setFocus({ id, key: ++keys.current });
  }

  async function runTest() {
    if (!test.message.trim() || running) return;
    setRunning(true);
    setHighlightOff(false);
    setTest((t) => ({ ...t, result: null }));
    try {
      const result = await treeApi<SimulateResult>(`${base}/simulate`, { method: 'POST', json: { message: test.message, leadStatus: test.stage || undefined } });
      setTest((t) => ({ ...t, result }));
      // Bring the match into view; one that's already on screen stays where it is.
      if (result.matched && result.nodeId) setFocus({ id: result.nodeId, key: ++keys.current });
    } catch {
      toast('Couldn’t run the test. Try again.', 'error');
    } finally {
      setRunning(false);
    }
  }

  // ───────── Positions ─────────
  const [fitKey, setFitKey] = useState(0);
  const [tidying, setTidying] = useState(false);
  const undo = useRef<ToastHandle | null>(null);
  useEffect(() => () => undo.current?.dismiss(), []);
  /** Save a set of positions; false when any of them couldn't be saved. */
  const savePositions = useCallback(async (at: Map<string, Point>) => {
    const done = await Promise.allSettled([...at].map(([id, p]) => patchStep(id, { positionX: p.x, positionY: p.y })));
    return done.every((r) => r.status === 'fulfilled');
  }, [patchStep]);

  // Steps without a saved position (sample data, an import) are placed once, and the places saved quietly.
  const placed = useRef(new Set<string>());
  useEffect(() => {
    const need = missingPositions(tree.nodes);
    const todo = new Map([...need].filter(([id]) => !placed.current.has(id)));
    if (todo.size === 0) return;
    for (const id of todo.keys()) placed.current.add(id);
    setTree((t) => withPositions(t, todo));
    void savePositions(todo);
  }, [tree.nodes, savePositions]);

  const dropStep = useCallback(async (id: string, x: number, y: number) => {
    const node = findEntry(treeRef.current.nodes, id)?.node;
    const was = node && positionOf(node);
    if (!was || (was.x === x && was.y === y)) return;
    setTree((t) => withPositions(t, new Map([[id, { x, y }]])));
    try {
      await patchStep(id, { positionX: x, positionY: y });
    } catch {
      setTree((t) => withPositions(t, new Map([[id, was]])));
      toast('Couldn’t save the position.', 'error');
    }
  }, [patchStep]);

  /** Move every card to `to` and save it; if any save fails, put them back where they were (`from`). */
  async function layOut(to: Map<string, Point>, from: Map<string, Point>, failed: string) {
    setTidying(true);
    setTree((t) => withPositions(t, to));
    setFitKey((k) => k + 1);
    const ok = await savePositions(to);
    if (!ok) {
      setTree((t) => withPositions(t, from));
      setFitKey((k) => k + 1);
      await savePositions(from);
      toast(failed, 'error');
    }
    setTidying(false);
    return ok;
  }
  async function tidy() {
    if (tidying || !tree.nodes?.length) return;
    undo.current?.dismiss();
    const from = new Map([...positionsOf(tree.nodes), ...missingPositions(tree.nodes)]);
    const to = tidyLayout(tree.nodes);
    if (await layOut(to, from, 'Couldn’t tidy up the layout. Try again.')) {
      undo.current = actionToast('Layout tidied', 'Undo', () => void layOut(from, to, 'Couldn’t undo the new layout. Try again.'));
    }
  }

  // ───────── Order and parent ─────────
  /** Save a move: each change in turn; if one fails, the ones already made are put back. */
  async function applyMove(patches: NodePatch[], optimistic: boolean) {
    const before = treeRef.current;
    if (optimistic) {
      const byId = new Map(patches.map((p) => [p.id, p]));
      setTree((t) => ({ ...t, nodes: mapNodes(t.nodes ?? [], (n) => { const p = byId.get(n.id); return p ? ({ ...n, ...p } as TreeNode) : n; }) }));
    }
    const done: NodePatch[] = [];
    try {
      for (const { id, ...change } of patches) { await patchStep(id, change); done.push({ id, ...change }); }
      await refresh();
      toast('Step moved');
    } catch {
      setTree(before);
      for (const { id, ...change } of done.reverse()) {
        const e = findEntry(before.nodes, id);
        if (!e) continue;
        const was: Record<string, unknown> = { sortOrder: e.node.sortOrder, parentId: e.parentId, positionX: e.node.positionX, positionY: e.node.positionY };
        await patchStep(id, Object.fromEntries(Object.keys(change).map((k) => [k, was[k]]))).catch(() => {});
      }
      toast('Couldn’t move the step. Try again.', 'error');
      await refresh().catch(() => {});
    }
  }

  // ───────── The tree itself ─────────
  const [activating, setActivating] = useState(false);
  async function setActive(on: boolean) {
    const failed = 'Couldn’t change the tree. Try again.';
    if (on) {
      // Only one tree can be active at a time, so say which one this switches off.
      setActivating(true);
      let other: DecisionTree | undefined;
      try {
        other = (await treeApi<{ trees?: DecisionTree[] }>(treesPath)).trees?.find((t) => t.isActive && t.id !== tree.id);
      } catch { toast(failed, 'error'); return; } finally { setActivating(false); }
      if (other && !(await confirmDialog({ title: 'Make this the active tree?', message: `${other.name} will stop being used. Only one tree can be active at a time.`, cancelLabel: 'Cancel', confirmLabel: 'Make active', plain: true }))) return;
    } else if (!(await confirmDialog({ title: 'Turn off this tree?', message: 'The assistant stops following it until you turn it back on.', cancelLabel: 'Keep it on', confirmLabel: 'Turn off', plain: true }))) return;
    setActivating(true);
    setTree((t) => ({ ...t, isActive: on }));
    try {
      await patchTree({ isActive: on });
      toast(on ? 'Tree is active' : 'Tree turned off');
    } catch {
      setTree((t) => ({ ...t, isActive: !on }));
      toast(failed, 'error');
    } finally {
      setActivating(false);
    }
  }

  const [whoOpen, setWhoOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [stepToDelete, setStepToDelete] = useState<{ id: string; label: string; under: string[] } | null>(null);
  const [deletingStep, setDeletingStep] = useState(false);
  const [treeDialog, setTreeDialog] = useState(false);
  const [deletingTree, setDeletingTree] = useState(false);

  const askDelete = useCallback((id: string) => {
    const e = findEntry(treeRef.current.nodes, id);
    if (e) setStepToDelete({ id, label: e.node.label || 'this step', under: idsUnder(e.node) });
  }, []);
  async function deleteStep() {
    if (!stepToDelete) return;
    setDeletingStep(true);
    try {
      await treeApi(`${base}/nodes/${stepToDelete.id}`, { method: 'DELETE' });
    } catch {
      toast('Couldn’t delete the step. Try again.', 'error');
      setDeletingStep(false);
      return;
    }
    const gone = new Set([stepToDelete.id, ...stepToDelete.under]);
    const open = panelRef.current;
    if (open?.type === 'node' && [open.target.nodeId, open.target.parentId].some((x) => x && gone.has(x))) { setDirty(false); setPanel(null); }
    await refresh().catch(() => toast('Deleted, but the tree couldn’t be reloaded. Refresh the page.', 'error'));
    toast('Step deleted');
    setDeletingStep(false);
    setStepToDelete(null);
  }

  async function deleteTree() {
    setDeletingTree(true);
    try {
      await treeApi(base, { method: 'DELETE' });
    } catch {
      toast('Couldn’t delete the tree. Try again.', 'error');
      setDeletingTree(false);
      return;
    }
    leaveOnPurpose();
    setDirty(false);
    clearDraft(draftKey(tree.id));
    // The toast is its own little app on the page, so it is still there on the list.
    toast('Tree deleted');
    router.push(listHref);
  }

  async function download() {
    const progress = toast('Preparing download…', 'ok', true);
    try {
      await downloadSheet(`${base}/export`, `${tree.name || 'decision-tree'}.xlsx`);
      progress.dismiss();
    } catch {
      progress.dismiss();
      toast('Couldn’t download the tree. Try again.', 'error');
    }
  }

  // One object for the canvas that never changes, always calling the latest functions.
  const calls = useRef<CanvasActions>(null as unknown as CanvasActions);
  calls.current = {
    open: (id) => void openStep(id),
    add: (parentId, action) => void openNew(parentId, action),
    move: (id, dir) => { const patches = reorderPatches(treeRef.current.nodes ?? [], id, dir); if (patches) void applyMove(patches, true); },
    moveUnder: (id) => setMoving(id),
    remove: askDelete,
    editWho: () => setWhoOpen(true),
  };
  const actions = useMemo<CanvasActions>(() => ({
    open: (id) => calls.current.open(id), add: (p, a) => calls.current.add(p, a), move: (id, d) => calls.current.move(id, d),
    moveUnder: (id) => calls.current.moveUnder(id), remove: (id) => calls.current.remove(id), editWho: () => calls.current.editWho(),
  }), []);

  const statuses = tree.targetStatuses ?? [];
  const testOpen = panel?.type === 'test';
  const empty = !tree.nodes?.length;
  const Dot = ({ className }: { className?: string }) => <span aria-hidden="true" className={cn('text-site-ink/35', className)}>·</span>;

  return (
    <>
      <TopBarCrumb href={listHref} section="Decision trees" name={tree.name} />
      <HeaderActions>
        <Button variant="secondary" aria-pressed={testOpen} onClick={() => void toggleTest()} leftIcon={<Play className="h-4 w-4" />} className={cn('max-sm:hidden', testOpen && '!bg-site-ink/[.08]')}>Test</Button>
        <Tooltip label="Test" side="bottom">
          <span className="inline-flex sm:hidden"><IconButton size="md" label="Test" title={undefined} aria-pressed={testOpen} onClick={() => void toggleTest()} className={cn(testOpen && 'bg-site-ink/[.08]')}><Play /></IconButton></span>
        </Tooltip>
        <Menu
          label="Tree actions"
          trigger={<Button variant="secondary" aria-label="Tree actions" className="!w-9 !px-0"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></Button>}
          items={[
            ...(CAN_RENAME ? [{ key: 'rename', label: 'Rename', icon: <Pencil />, onSelect: () => setRenameOpen(true) }] : []),
            { key: 'import', label: 'Import from Excel', icon: <Upload />, onSelect: () => setImportOpen(true) },
            { key: 'export', label: 'Download as Excel', icon: <Download />, onSelect: () => void download() },
            { key: 'sep', separator: true as const },
            { key: 'delete', label: 'Delete tree', icon: <Trash2 />, tone: 'danger' as const, onSelect: () => setTreeDialog(true) },
          ]}
        />
      </HeaderActions>

      {/* The window height, less the floating top bar (86px) and 24px under the canvas. */}
      <div className="flex h-[calc(100dvh-110px)] min-h-[560px] flex-col gap-3 lg:-mb-2">
        <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2 px-1 text-[14px] text-site-ink/70">
          <Badge tone={tree.isActive ? 'mint' : 'neutral'} className="h-[22px] px-2.5 text-[13px]">{tree.isActive ? 'Active' : 'Draft'}</Badge>
          <Dot />
          <span>Responds to</span>
          {(statuses.length ? statuses.map(statusLabel) : ['All leads']).map((l) => <Badge key={l} tone="sand" className="h-[22px] px-2.5 text-[13px]">{l}</Badge>)}
          <button type="button" aria-label="Edit who this tree responds to" onClick={() => setWhoOpen(true)} className="rounded font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/40">Edit</button>
          {/* On a phone the date wraps to its own line, where a leading or trailing dot would hang. */}
          <Dot className="max-sm:hidden" />
          <span suppressHydrationWarning>Last edited {relativeLong(tree.updatedAt || tree.createdAt)}</span>
          <span className="ml-auto flex items-center gap-2.5 max-lg:ml-0 max-lg:basis-full">
            <span className="font-medium text-site-ink2" aria-hidden="true">Active</span>
            <Switch label="Active" checked={tree.isActive} loading={activating} onChange={(on) => void setActive(on)} />
          </span>
        </div>

        <div className="flex min-h-[480px] flex-1 gap-3">
          <div className="relative min-w-0 flex-1 overflow-hidden rounded-[14px] border border-[var(--border-default)] bg-white">
            {empty ? (
              <div className="flex h-full flex-col items-center justify-center px-4">
                <StartPill who={startWho(statuses)} onClick={() => setWhoOpen(true)} />
                <span aria-hidden="true" className="h-10 w-px bg-site-ink/20" />
                <Menu
                  label="Add the first step" heading="Add a step" align="start" items={blockItems((a) => void openNew(null, a))}
                  trigger={<button type="button" className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-dashed border-site-ink/40 bg-white px-5 text-[14px] font-medium text-site-ink2 outline-none hover:bg-site-sand/50 focus-visible:ring-2 focus-visible:ring-site-ink/50"><Plus className="h-4 w-4" aria-hidden="true" />Add the first step</button>}
                />
              </div>
            ) : (
              <TreeCanvas
                tree={tree} selectedId={selectedId} lit={lit} matchedId={lit.size ? test.result?.nodeId ?? null : null} focus={focus} fitKey={fitKey}
                actions={actions} tidying={tidying} onTidy={() => void tidy()} onDrop={(id, x, y) => void dropStep(id, x, y)}
                onPaneClick={() => { if (testOpen) setHighlightOff(true); }}
              />
            )}
          </div>

          {panel?.type === 'node' && (
            <NodePanel
              key={panel.target.key} studioId={studioId} tree={tree} target={panel.target} sheet={narrow} superAdmin={superAdmin}
              onDirty={setDirty} onClose={() => void closePanel()} onSaved={stepSaved} onDelete={askDelete}
            />
          )}
          {testOpen && (
            <TestPanel
              tree={tree} sheet={narrow} state={test} running={running} onChange={(c) => setTest((t) => ({ ...t, ...c }))} onRun={() => void runTest()}
              onClose={() => setPanel(null)} onAddCatchAll={(a) => void openNew(null, a, 'default')}
            />
          )}
        </div>
      </div>

      <RespondsToDialog open={whoOpen} current={statuses} onClose={() => setWhoOpen(false)} onSave={async (next) => { await patchTree({ targetStatuses: next }); toast('Updated who this tree responds to'); }} />
      {CAN_RENAME && (
        <RenameDialog
          open={renameOpen} current={tree.name} onClose={() => setRenameOpen(false)}
          onSave={async (name) => {
            try { await patchTree({ name }); } catch (e) { throw e instanceof ApiError ? e : new Error('rename'); }
            toast('Tree renamed');
            router.refresh(); // the tab's title comes from the server
          }}
        />
      )}
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} studioId={studioId} treeId={tree.id} onImported={refresh} />
      <MoveUnderDialog
        step={moving ? findEntry(tree.nodes, moving)?.node ?? null : null} targets={moving ? moveTargets(tree.nodes ?? [], moving) : []} onClose={() => setMoving(null)}
        onMove={async (parentId) => { const patches = moving ? moveUnderPatches(treeRef.current.nodes ?? [], moving, parentId) : null; if (patches) await applyMove(patches, false); }}
      />
      <PlainConfirm
        open={stepToDelete !== null} destructive busy={deletingStep} busyLabel="Deleting…" confirmLabel="Delete"
        title={`Delete ${stepToDelete?.label ?? ''}?`}
        message={stepToDelete?.under.length ? `This also deletes the ${stepToDelete.under.length} ${stepToDelete.under.length === 1 ? 'step' : 'steps'} under it. This can’t be undone.` : 'This can’t be undone.'}
        onCancel={() => setStepToDelete(null)} onConfirm={() => void deleteStep()}
      />
      <PlainConfirm
        open={treeDialog} destructive busy={deletingTree} busyLabel="Deleting…" confirmLabel="Delete tree"
        title={`Delete ${tree.name}?`} message="All its steps are deleted too. This can’t be undone."
        onCancel={() => setTreeDialog(false)} onConfirm={() => void deleteTree()}
      />
    </>
  );
}
