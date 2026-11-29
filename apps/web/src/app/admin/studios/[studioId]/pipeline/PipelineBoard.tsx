'use client';

// The Pipeline board: four working stages as columns, Paused and Dropped as rails, cold conversations in a sheet. Changes show
// at once (laid over the server's list until it catches up) and go back if the server says no.
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { GitBranch, Plus, Snowflake } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button } from '@/components/ui/Button';
import { actionToast, toast, type ToastHandle } from '@/components/ui/toast';
import { LEAD_STATUS_LABELS, type Campaign, type ColdLead, type Lead, type LeadStatus } from '@/lib/types';
import { AddLeadSheet } from '../leads/AddLeadSheet';
import { DeleteLeadDialog } from '../leads/DeleteLeadDialog';
import { useLeadSelection } from '../leads/LeadSelectionContext';
import { TurnOnAiForSelectedDialog } from '../leads/TurnOnAiForSelectedDialog';
import { movePipelineColdLead, updatePipelineStatus } from '../leads/actions';
import { ColdSheet } from './ColdSheet';
import { Column, Rail } from './Column';
import { DragCard, LeadCard } from './LeadCard';
import { MessageDialog } from './MessageDialog';
import { SelectionBar } from './SelectionBar';
import { TopBar } from './TopBar';
import { announcements, boardCollision, columnKeys, screenReaderInstructions } from './dnd';
import { RAILS, STAGES, WORKING, applyOps, bulkMessage, cardName, coldMatches, coldName, leadsHref, pendingOps, summaryLine, type Board, type Op } from './logic';

const RAILS_KEY = 'pipeline:rails';
const REFRESH_MS = 15_000;
/** Anything open over the board: a sheet, dialog, menu, popover or tooltip. */
const OVERLAY = '[role="dialog"], [role="menu"], [data-radix-popper-content-wrapper]';
const KEYS = { start: ['Space'], cancel: ['Escape'], end: ['Space'] };

export function PipelineBoard({ studioId, server, cold, search, campaigns, campaignsForbidden }: {
  studioId: string; server: Board; cold: ColdLead[]; search: string; campaigns: Campaign[]; campaignsForbidden: boolean;
}) {
  const router = useRouter();
  const selection = useLeadSelection();

  // Changes shown before the server's list has them. The ref lets a request that finishes later see the latest set.
  const [ops, setOpsState] = useState<Op[]>([]);
  const opsRef = useRef<Op[]>([]);
  const setOps = (fn: (prev: Op[]) => Op[]) => { opsRef.current = fn(opsRef.current); setOpsState(opsRef.current); };
  useEffect(() => { setOps((prev) => pendingOps(server, prev, Date.now())); }, [server]);
  const board = useMemo(() => applyOps(server, ops, search), [server, ops, search]);
  const saving = new Set(ops.flatMap((o) => (o.kind === 'move' && o.saved === undefined ? [o.lead.id] : [])));
  // Every card seen, so a ticked one that a search has since hidden can still be moved.
  const seen = useRef(new Map<string, Lead>());
  useEffect(() => { for (const s of STAGES) for (const l of board.columns[s]) seen.current.set(l.id, l); }, [board]);

  // Which rails are open, remembered on this device.
  const [openRails, setOpenRails] = useState<LeadStatus[]>([]);
  useEffect(() => {
    try {
      const kept = JSON.parse(window.localStorage.getItem(RAILS_KEY) ?? '[]') as unknown;
      if (Array.isArray(kept)) setOpenRails(RAILS.filter((s) => kept.includes(s)));
    } catch { /* no storage, or something else wrote it: both rails stay shut */ }
  }, []);
  function setRail(status: LeadStatus, open: boolean) {
    const next = open ? [...openRails.filter((s) => s !== status), status] : openRails.filter((s) => s !== status);
    setOpenRails(next);
    try { window.localStorage.setItem(RAILS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }

  const [dragging, setDragging] = useState<Lead | null>(null);
  const draggingRef = useRef(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [coldOpen, setColdOpen] = useState(false);
  const [coldSelected, setColdSelected] = useState<Set<string>>(new Set());
  const [coldGone, setColdGone] = useState<Set<string>>(new Set());
  const [messaging, setMessaging] = useState(false);

  const coldAll = cold.filter((c) => !coldGone.has(c.conversationId));
  const coldRows = coldAll.filter((c) => coldMatches(c, search));
  const targets = coldRows.filter((c) => coldSelected.has(c.conversationId));

  // A quiet re-read, held back while the person is in the middle of something.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden || draggingRef.current || document.querySelector(OVERLAY)) return;
      router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);

  // Esc lets go of the ticked cards, unless it has something nearer to close. It looks first (capture on window): by the time
  // the event has bubbled, a dialog has already closed and gone, and an open tooltip has claimed the key.
  const { clear } = selection;
  const ticked = selection.selected.size;
  useEffect(() => {
    if (ticked === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !draggingRef.current && !document.querySelector('[role="dialog"], [role="menu"]')) clear();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ticked, clear]);

  const undoToast = useRef<ToastHandle | null>(null);
  useEffect(() => () => undoToast.current?.dismiss(), []);

  /** One card to another stage. `quiet`: the caller says how it went (bulk moves and Undo). */
  async function moveLead(lead: Lead, to: LeadStatus, quiet = false): Promise<{ ok: boolean; error?: string }> {
    const from = lead.status;
    if (to === from) return { ok: true };
    const previous = opsRef.current.find((o) => o.kind === 'move' && o.lead.id === lead.id);
    const op: Op = { kind: 'move', lead, to };
    setOps((prev) => [...prev.filter((o) => o !== previous), op]);
    const res = await updatePipelineStatus(studioId, lead.id, to).catch(() => ({ ok: false as const, error: 'Check your connection and try again.' }));
    // (A later move of the same card replaces this entry; then there is nothing of ours left to settle.)
    if (!res.ok) {
      setOps((prev) => prev.flatMap((o) => (o === op ? (previous ? [previous] : []) : [o])));
      if (!quiet) toast(`Couldn’t move ${cardName(lead)}. ${res.error}`, 'error');
      return { ok: false, error: res.error };
    }
    setOps((prev) => prev.map((o) => (o === op ? { ...op, saved: Date.now() } : o)));
    router.refresh();
    if (!quiet) {
      undoToast.current?.dismiss();
      undoToast.current = actionToast(`Moved ${cardName(lead)} to ${LEAD_STATUS_LABELS[to]}`, 'Undo', () => {
        void moveLead({ ...lead, status: to }, from, true).then((back) => {
          if (back.ok) toast(`Moved ${cardName(lead)} back to ${LEAD_STATUS_LABELS[from]}`);
          else toast(`Couldn’t move ${cardName(lead)}. ${back.error}`, 'error');
        });
      });
    }
    return { ok: true };
  }

  const findCard = (id: string) => STAGES.flatMap((s) => board.columns[s]).find((l) => l.id === id) ?? seen.current.get(id);

  /** Every ticked card to one stage, one request each. The ones that fail stay ticked. */
  async function bulkMove(to: LeadStatus) {
    const ids = [...selection.selected];
    const todo = ids.map(findCard).filter((l): l is Lead => !!l && l.status !== to);
    const stage = LEAD_STATUS_LABELS[to];
    if (todo.length === 0) { toast(`Already in ${stage}`); selection.clear(); return; }
    setBulkBusy(true);
    undoToast.current?.dismiss();
    const progress = toast(`Moving 1 of ${todo.length}…`, 'ok', true);
    const failed = new Set<string>();
    for (const [i, lead] of todo.entries()) {
      progress.update(`Moving ${i + 1} of ${todo.length}…`);
      if (!(await moveLead(lead, to, true)).ok) failed.add(lead.id);
    }
    progress.dismiss();
    toast(bulkMessage(todo.length - failed.size, failed.size, stage), failed.size ? 'error' : 'ok');
    selection.remove(ids.filter((id) => !failed.has(id)));
    setBulkBusy(false);
  }

  const forgetCold = (ids: string[]) => setColdSelected((prev) => { const next = new Set(prev); for (const id of ids) next.delete(id); return next; });

  async function moveCold(row: ColdLead, to: LeadStatus) {
    const id = row.conversationId;
    setColdGone((prev) => new Set(prev).add(id));
    const res = await movePipelineColdLead(studioId, id, to).catch(() => ({ ok: false as const, error: 'Check your connection and try again.' }));
    if (!res.ok) {
      setColdGone((prev) => { const next = new Set(prev); next.delete(id); return next; });
      toast(`Couldn’t move ${coldName(row)}. ${res.error}`, 'error');
      return;
    }
    forgetCold([id]);
    toast(`Added ${coldName(row)} to ${LEAD_STATUS_LABELS[to]}`);
    router.refresh();
  }

  function sent(ids: string[], count: number) {
    setColdGone((prev) => new Set([...prev, ...ids]));
    forgetCold(ids);
    setMessaging(false);
    toast(`Sent to ${count} ${count === 1 ? 'conversation' : 'conversations'}`);
    router.refresh();
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // On touch, a short hold starts a move, so a swipe still scrolls the board.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: columnKeys, keyboardCodes: KEYS }),
  );
  function onDragStart(e: DragStartEvent) {
    draggingRef.current = true;
    setDragging((e.active.data.current as { lead: Lead }).lead);
  }
  function onDragStop() {
    draggingRef.current = false;
    setDragging(null);
  }
  function onDragEnd(e: DragEndEvent) {
    onDragStop();
    const lead = (e.active.data.current as { lead?: Lead } | undefined)?.lead;
    const to = e.over?.id as LeadStatus | undefined;
    if (lead && to) void moveLead(lead, to);
  }

  const column = (status: LeadStatus, onCollapse?: () => void) => (
    <Column key={status} status={status} count={board.totals[status] ?? 0} shown={board.columns[status].length} href={leadsHref(studioId, status, search)} onCollapse={onCollapse}>
      {board.columns[status].map((lead) => (
        <LeadCard
          key={lead.id} lead={lead} studioId={studioId} selected={selection.selected.has(lead.id)} saving={saving.has(lead.id)}
          onOpen={() => router.push(`/admin/studios/${studioId}/leads/${lead.id}`)}
          onMove={(to) => void moveLead(lead, to)}
          onToggle={() => selection.toggle(lead.id, { name: cardName(lead), dnd: !!lead.dndEnabled })}
          onDelete={() => setDeleting({ id: lead.id, name: lead.name?.trim() ?? '' })}
        />
      ))}
    </Column>
  );
  const tracks = [...WORKING.map(() => 'minmax(240px,1fr)'), ...RAILS.map((s) => (openRails.includes(s) ? 'minmax(240px,1fr)' : '40px'))].join(' ');

  return (
    <>
      <TopBar search={search} coldCount={coldRows.length} onOpenCold={() => setColdOpen(true)} onAddLead={() => setAdding(true)} />

      {board.total === 0 ? (
        <div className="grid min-h-[420px] place-items-center rounded-[14px] border border-[var(--border-default)] bg-white px-6 py-14 text-center">
          <div className="max-w-sm">
            <GitBranch className="mx-auto h-9 w-9 text-site-ink2" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="mt-4 text-[16px] font-semibold text-site-ink2">No leads yet</h2>
            <p className="mt-2 text-[15px] leading-6 text-site-ink/60">When people fill in a campaign form, or you add someone, they’ll show up here.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <Button onClick={() => setAdding(true)} leftIcon={<Plus className="h-4 w-4" />}>Add lead</Button>
              {coldAll.length > 0 && (
                <Button variant="secondary" onClick={() => setColdOpen(true)} leftIcon={<Snowflake className="h-4 w-4" />}>
                  Review {coldAll.length} cold {coldAll.length === 1 ? 'conversation' : 'conversations'}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex h-[calc(100dvh-112px)] min-h-[440px] min-w-0 flex-col gap-3 lg:h-[calc(100dvh-118px)]">
          <div className="flex shrink-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
            <p className="text-[14px] tabular-nums text-site-ink2" aria-live="polite">{summaryLine(board, search)}</p>
            <p className="hidden text-[13px] text-site-ink/55 sm:block">Drag a card, or use its menu, to change its stage</p>
          </div>
          <DndContext
            id="pipeline-board" sensors={sensors} collisionDetection={boardCollision}
            accessibility={{ announcements, screenReaderInstructions }}
            onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={onDragStop}
          >
            {/* The board scrolls sideways in here; the page never does. Room is left under it for the selection bar. */}
            <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden pb-1 [scrollbar-color:rgba(18,19,24,.18)_transparent] [scrollbar-width:thin]">
              <div className="grid h-full grid-rows-[minmax(0,1fr)] gap-3" style={{ gridTemplateColumns: tracks, ...(ticked > 0 ? { '--board-foot': '80px' } : {}) } as CSSProperties}>
                {WORKING.map((s) => column(s))}
                {RAILS.map((s) => (openRails.includes(s)
                  ? column(s, () => setRail(s, false))
                  : <Rail key={s} status={s} count={board.totals[s] ?? 0} onExpand={() => setRail(s, true)} />))}
              </div>
            </div>
            <DragOverlay dropAnimation={null}>{dragging ? <DragCard lead={dragging} studioId={studioId} /> : null}</DragOverlay>
          </DndContext>
        </div>
      )}

      <SelectionBar count={ticked} busy={bulkBusy} onMove={(to) => void bulkMove(to)} onTurnOnAi={() => setAiOpen(true)} onClear={selection.clear} />
      <TurnOnAiForSelectedDialog open={aiOpen} onClose={() => setAiOpen(false)} studioId={studioId} />

      {/* Order matters: the Message dialog opens over the Cold sheet. */}
      <ColdSheet
        open={coldOpen} onClose={() => setColdOpen(false)} studioId={studioId} rows={coldRows} search={search}
        selected={coldSelected} onSelected={setColdSelected} onMessage={() => setMessaging(true)} onMove={(row, to) => void moveCold(row, to)}
        onOpenRow={(href) => router.push(href)}
      />
      <MessageDialog open={messaging} onClose={() => setMessaging(false)} studioId={studioId} targets={targets} onSent={sent} />

      <AddLeadSheet
        open={adding} onClose={() => setAdding(false)} studioId={studioId} campaigns={campaigns} campaignsForbidden={campaignsForbidden}
        onAdded={(lead) => setOps((prev) => [{ kind: 'add', lead, saved: Date.now() }, ...prev])}
      />
      <DeleteLeadDialog
        studioId={studioId} lead={deleting} onClose={() => setDeleting(null)}
        onDeleted={(id) => {
          const lead = findCard(id);
          if (lead) setOps((prev) => [...prev.filter((o) => o.lead.id !== id), { kind: 'delete', lead, saved: Date.now() }]);
          selection.remove([id]);
          setDeleting(null);
          toast('Lead deleted');
          router.refresh();
        }}
      />
    </>
  );
}
