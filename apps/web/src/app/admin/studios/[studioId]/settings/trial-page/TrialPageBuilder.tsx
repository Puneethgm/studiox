'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent, type Modifier } from '@dnd-kit/core';
import {
  Banknote, Calendar, CreditCard, Eye, Image as ImageIcon, Link2, Mail, MousePointerClick, Redo2, Type, Undo2, User, Users, Video,
} from 'lucide-react';
import { HeaderActions, HeaderActionsLeft } from '@/components/HeaderActions';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconButton } from '@/components/ui/IconButton';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { onSessionExpiring, saveDraft, loadDraft, clearDraft } from '@/lib/sessionGuard';
import { defaultTrialPageBackground, computeCanvasHeight, CANVAS_WIDTH } from '@/lib/trialPageDefaults';
import type { PageBlock, PageBlockType, PageBackground, ImageBlockContent } from '@/lib/types';
import {
  BLOCK_LABEL, ONCE_ONLY, builderDefaults, formatTrialPrice, historyReducer, isLink, newBlockDefaults, place, resized, startHistory,
  type Doc,
} from './blocks';
import { BlockSettings, PageBackgroundCard, PanelCard, PanelHint } from './BlockSettings';
import { CopyLinkDialog, SaveBeforePreviewDialog } from './BuilderDialogs';
import { DraggableBlock, StaticBlock } from './DraggableBlock';

// Left rail 224 + gap + canvas card (390 canvas + 2 × 12 padding) + gap + panel 288 + two gaps of 16.
const EDITOR_MIN_WIDTH = 224 + 16 + (CANVAS_WIDTH + 24) + 16 + 288;

const PALETTE: { type: PageBlockType; icon: React.ElementType }[] = [
  { type: 'text', icon: Type },
  { type: 'image', icon: ImageIcon },
  { type: 'video', icon: Video },
  { type: 'name_field', icon: User },
  { type: 'email_field', icon: Mail },
  { type: 'gender_field', icon: Users },
  { type: 'dob_field', icon: Calendar },
  { type: 'amount_display', icon: Banknote },
  { type: 'card_fields', icon: CreditCard },
  { type: 'pay_button', icon: MousePointerClick },
];

export function TrialPageBuilder({
  studioId,
  slug,
  brandColor,
  currency,
  trialAmountSgd,
  initialBlocks,
  initialBackground,
}: {
  studioId: string;
  slug: string;
  brandColor: string;
  currency?: string;
  /** Minor units (1500 = 15.00). */
  trialAmountSgd?: number;
  initialBlocks: PageBlock[] | null;
  initialBackground: PageBackground | null;
}) {
  const router = useRouter();
  const [start] = useState<Doc>(() => ({
    blocks: initialBlocks && initialBlocks.length > 0 ? initialBlocks : builderDefaults(brandColor),
    background: initialBackground ?? defaultTrialPageBackground(),
  }));
  const [history, dispatch] = useReducer(historyReducer, start, startHistory);
  const doc = history.present;
  const { blocks, background } = doc;
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(start));
  const dirty = JSON.stringify(doc) !== savedJson;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [askPreview, setAskPreview] = useState(false);
  const [copyUrl, setCopyUrl] = useState<string | null>(null);
  const [editable, setEditable] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const altRef = useRef(false);
  const live = useRef({ doc, dirty, blocks });
  live.current = { doc, dirty, blocks };

  const edit = useCallback((update: (d: Doc) => Doc, key?: string) => dispatch({ type: 'edit', update, key, at: Date.now() }), []);
  const patchBlock = useCallback(
    (id: string, patch: Partial<PageBlock>) => edit((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }), `block:${id}`),
    [edit],
  );

  // The three-column editor needs 958px of content width (about 1260px of screen with the sidebar open); below that the canvas is read-only.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setEditable(el.clientWidth >= EDITOR_MIN_WIDTH);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Session rescue: if the session dies while there are unsaved edits, stash them so the forced /login redirect doesn't lose them;
  // they come back (with a toast) the next time this builder opens.
  const draftKey = `trial-page:${studioId}`;
  useEffect(() => onSessionExpiring(() => {
    if (live.current.dirty) saveDraft(draftKey, live.current.doc);
  }), [draftKey]);
  useEffect(() => {
    const restored = loadDraft<Doc>(draftKey);
    if (!restored) return;
    clearDraft(draftKey);
    if (!Array.isArray(restored.blocks) || !restored.background) return;
    edit(() => ({ blocks: restored.blocks, background: restored.background }));
    toast('Restored your unsaved page layout from before you were logged out.');
    // Runs once on mount only: a one-time rescue of a draft left by a session that died while this builder was open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unsaved changes: the browser's own prompt when the tab is closed or reloaded, and our "Discard changes?" dialog on any in-app link.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      e.preventDefault();
      e.stopPropagation();
      void confirmDialog({
        title: 'Discard changes?',
        message: 'Your changes to this page haven’t been saved, and leaving now will lose them.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        tone: 'danger',
        destructive: true,
      }).then((ok) => { if (ok) router.push(url.pathname + url.search + url.hash); });
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, router]);

  // Alt at the moment of the drop turns the 8px snap off.
  useEffect(() => {
    const track = (e: Event) => { altRef.current = (e as KeyboardEvent | PointerEvent).altKey; };
    const names = ['keydown', 'keyup', 'pointerdown', 'pointermove', 'pointerup'];
    names.forEach((n) => window.addEventListener(n, track, true));
    return () => names.forEach((n) => window.removeEventListener(n, track, true));
  }, []);

  // Keyboard: Ctrl/Cmd+Z undo, Shift+Ctrl/Cmd+Z (or Y) redo, arrows nudge the selected block 1px (Shift: 8px), Esc deselects.
  // Typing in a field keeps its own keys, and an open dialog gets all of them.
  useEffect(() => {
    if (!editable) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      if (typing || document.querySelector('[role="dialog"]')) return;
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && (key === 'z' || key === 'y')) {
        e.preventDefault();
        dispatch({ type: key === 'y' || e.shiftKey ? 'redo' : 'undo' });
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { setSelectedId(null); return; }
      const step = e.shiftKey ? 8 : 1;
      const move = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
      if (!move || !selectedId) return;
      e.preventDefault();
      edit((d) => ({
        ...d,
        blocks: d.blocks.map((b) => (b.id === selectedId ? { ...b, ...place(b, b.x + move[0]!, b.y + move[1]!, true) } : b)),
      }), `nudge:${selectedId}`);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editable, selectedId, edit]);

  // Drag: a drag only starts after 4px, so a plain click still selects. The block follows the same snap-and-clamp rule while it moves and when it lands.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const modifiers = useMemo<Modifier[]>(() => [({ transform, active }) => {
    const b = live.current.blocks.find((x) => x.id === active?.id);
    if (!b) return transform;
    const p = place(b, b.x + transform.x, b.y + transform.y, altRef.current);
    return { ...transform, x: p.x - b.x, y: p.y - b.y };
  }], []);
  function handleDragEnd({ active, delta }: DragEndEvent) {
    if (!delta.x && !delta.y) return;
    edit((d) => ({
      ...d,
      blocks: d.blocks.map((b) => (b.id === active.id ? { ...b, ...place(b, b.x + delta.x, b.y + delta.y, altRef.current) } : b)),
    }));
  }

  function addBlock(type: PageBlockType) {
    const id = `block-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    edit((d) => ({ ...d, blocks: [...d.blocks, { id, ...newBlockDefaults(type, Math.max(0, ...d.blocks.map((b) => b.zIndex)) + 1, brandColor) }] }));
    setSelectedId(id);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteBlock(b: PageBlock) {
    // The checkout asks for a name and an email, so a page without those fields can't take a payment.
    if (b.type === 'name_field' || b.type === 'email_field') {
      const ok = await confirmDialog({
        title: `Delete the ${BLOCK_LABEL[b.type].toLowerCase()} field?`,
        message: 'Customers fill this in before paying, so some can’t complete payment without it. You can add it back from the list, or undo with Ctrl or Cmd + Z.',
        confirmLabel: 'Delete',
        tone: 'danger',
        destructive: true,
      });
      if (!ok) return;
    }
    edit((d) => ({ ...d, blocks: d.blocks.filter((x) => x.id !== b.id) }));
    setSelectedId(null);
  }

  const selected = blocks.find((b) => b.id === selectedId) ?? null;
  const counts = blocks.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.type]: (acc[b.type] ?? 0) + 1 }), {});
  const amountText = formatTrialPrice(trialAmountSgd, currency);
  const canvasStyle: React.CSSProperties = {
    width: CANVAS_WIDTH,
    height: computeCanvasHeight(blocks),
    backgroundColor: background.color,
    backgroundImage: background.imageUrl ? `url(${background.imageUrl})` : undefined,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
  };

  async function save(): Promise<boolean> {
    const snapshot = live.current.doc;
    const n = (t: PageBlockType) => snapshot.blocks.filter((b) => b.type === t).length;
    setSaveError(null);
    const problem =
      n('card_fields') !== 1 || n('pay_button') !== 1
        ? 'The page needs exactly one Card fields block and one Pay button block.'
        : !isLink((snapshot.background.imageUrl ?? '').trim()) || snapshot.blocks.some((b) => (b.type === 'image' || b.type === 'video') && !isLink(((b.content as ImageBlockContent).url ?? '').trim()))
          ? 'Fix the links that don’t start with https:// before saving.'
          : null;
    if (problem) {
      setSaveError(problem);
      toast(problem, 'error');
      return false;
    }
    setSaving(true);
    try {
      await api(`/api/v1/me/studios/${studioId}/trial-page-layout`, { method: 'PUT', json: { blocks: snapshot.blocks, background: snapshot.background } });
      setSavedJson(JSON.stringify(snapshot));
      toast('Trial page saved');
      return true;
    } catch (e) {
      const msg = e instanceof Error && e.message && !/^HTTP \d+$/.test(e.message) ? e.message : 'Couldn’t save the page. Try again.';
      setSaveError(msg);
      toast(msg, 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }

  const previewUrl = `/trial-details/preview?studio=${encodeURIComponent(slug)}`;
  async function saveAndPreview() {
    // Opened inside the click, before the save, so pop-up blockers allow it; it gets its address once the save is done.
    const w = window.open('about:blank', '_blank');
    const ok = await save();
    if (ok && w) w.location.href = previewUrl;
    else w?.close();
    setAskPreview(false);
  }
  function previewSaved() {
    window.open(previewUrl, '_blank', 'noopener,noreferrer');
    setAskPreview(false);
  }
  async function copyLink() {
    const url = `${window.location.origin}/trial-details/studio/${encodeURIComponent(slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch {
      toast('Couldn’t copy the link', 'error');
      setCopyUrl(url);
    }
  }

  return (
    <div ref={rootRef} className="space-y-4">
      <HeaderActionsLeft>
        <span className="hidden items-center gap-2.5 sm:flex">
          <span aria-hidden="true" className="text-[22px] leading-none text-[var(--text-secondary)] sm:text-[26px]">/</span>
          <span className="whitespace-nowrap font-display text-[22px] font-normal leading-none tracking-[-0.02em] text-site-ink2 sm:text-[26px] dark:text-white">Trial page</span>
        </span>
      </HeaderActionsLeft>
      <HeaderActions>
        {editable && dirty && <span role="status" className="mr-1 hidden whitespace-nowrap text-[13px] text-[var(--text-secondary)] sm:inline">Unsaved changes</span>}
        {slug && (
          <Tooltip label="Opens the last saved version in a new tab." side="bottom">
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => { if (dirty) { e.preventDefault(); setAskPreview(true); } }}
              className={buttonClass('secondary', 'sm', 'max-sm:w-8 max-sm:px-0')}
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span className="max-sm:sr-only">Preview</span>
            </a>
          </Tooltip>
        )}
        {slug && (
          <Tooltip label="Copies the public link. Anyone who pays through it becomes a new lead." side="bottom">
            <Button variant="secondary" size="sm" className="max-sm:w-8 max-sm:px-0" leftIcon={<Link2 className="h-4 w-4" aria-hidden="true" />} onClick={copyLink}>
              <span className="max-sm:sr-only">Copy link</span>
            </Button>
          </Tooltip>
        )}
        {editable && <Button size="sm" loading={saving} onClick={() => void save()}>Save</Button>}
      </HeaderActions>

      <p className="text-[15px] text-[var(--text-secondary)]">Design the page customers see when they pay for a trial or first visit.</p>
      {saveError && <p role="alert" className="text-[14px] font-medium text-red-600 dark:text-red-400">{saveError}</p>}

      {editable ? (
        <div className="grid grid-cols-[224px_minmax(0,1fr)_288px] items-start gap-4">
          <div className="space-y-4">
            <PanelCard title="Add a block">
              <div className="-mx-1 space-y-0.5">
                {PALETTE.map(({ type, icon: Icon }) => {
                  const added = ONCE_ONLY.has(type) && (counts[type] ?? 0) >= 1;
                  const row = (
                    <button type="button" disabled={added} onClick={() => addBlock(type)} className={buttonClass('ghost', 'md', 'w-full justify-start gap-2.5 px-3 font-normal')}>
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1 text-left">{BLOCK_LABEL[type]}</span>
                      {added && <span className="text-[13px] text-zinc-600">Added</span>}
                    </button>
                  );
                  return added ? <Tooltip key={type} label="Only one per page"><span className="block">{row}</span></Tooltip> : <div key={type}>{row}</div>;
                })}
              </div>
            </PanelCard>
            <PageBackgroundCard
              studioId={studioId}
              color={background.color}
              imageUrl={background.imageUrl ?? ''}
              onColor={(color) => edit((d) => ({ ...d, background: { ...d.background, color } }), 'bg-color')}
              onImage={(imageUrl) => edit((d) => ({ ...d, background: { ...d.background, imageUrl: imageUrl || undefined } }), 'bg-image')}
            />
          </div>

          <Card noPadding className="overflow-hidden">
           <div className="flex h-[calc(100vh-152px)] min-h-[560px] flex-col">
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-default)] pl-4 pr-2">
              <p className="text-[14px] text-[var(--text-secondary)]">Phone view</p>
              <div className="flex items-center gap-0.5">
                <IconButton label="Undo" disabled={history.past.length === 0} onClick={() => dispatch({ type: 'undo' })}><Undo2 /></IconButton>
                <IconButton label="Redo" disabled={history.future.length === 0} onClick={() => dispatch({ type: 'redo' })}><Redo2 /></IconButton>
              </div>
            </div>
            <div ref={scrollRef} onClick={() => setSelectedId(null)} className="min-h-0 flex-1 overflow-auto bg-zinc-100 px-3 py-6 dark:bg-zinc-900">
              <div className="mx-auto" style={{ width: CANVAS_WIDTH }}>
                <DndContext sensors={sensors} modifiers={modifiers} onDragStart={(e) => setSelectedId(String(e.active.id))} onDragEnd={handleDragEnd}>
                  <div onClick={() => setSelectedId(null)} className="relative overflow-hidden rounded-2xl shadow-card ring-1 ring-black/5" style={canvasStyle}>
                    {blocks.map((block) => (
                      <DraggableBlock
                        key={block.id}
                        block={block}
                        isSelected={block.id === selectedId}
                        amountText={amountText}
                        onSelect={() => setSelectedId(block.id)}
                        onResize={(w, h) => patchBlock(block.id, resized(block, w, h))}
                      />
                    ))}
                  </div>
                </DndContext>
              </div>
            </div>
           </div>
          </Card>

          <div>
            {selected ? (
              <BlockSettings key={selected.id} block={selected} studioId={studioId} onPatch={(patch) => patchBlock(selected.id, patch)} onDelete={() => void deleteBlock(selected)} />
            ) : (
              <PanelHint />
            )}
          </div>
        </div>
      ) : (
        <ReadOnlyCanvas blocks={blocks} canvasStyle={canvasStyle} amountText={amountText} />
      )}

      <SaveBeforePreviewDialog open={askPreview} saving={saving} onClose={() => setAskPreview(false)} onSave={() => void saveAndPreview()} onSkip={previewSaved} />
      <CopyLinkDialog url={copyUrl} onClose={() => setCopyUrl(null)} />
    </div>
  );
}

/** Below the editor width: the page as customers see it, shrunk to fit, with a note. */
function ReadOnlyCanvas({ blocks, canvasStyle, amountText }: { blocks: PageBlock[]; canvasStyle: React.CSSProperties; amountText: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 32) / CANVAS_WIDTH));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const height = canvasStyle.height as number;
  return (
    <Card noPadding className="overflow-hidden">
      <p className="border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-[var(--text-secondary)]">Edit your trial page on a larger screen.</p>
      <div ref={ref} className="bg-zinc-100 px-4 py-6 dark:bg-zinc-900">
        <div className="mx-auto" style={{ width: CANVAS_WIDTH * scale, height: height * scale }}>
          <div className="relative origin-top-left overflow-hidden rounded-2xl shadow-card ring-1 ring-black/5" style={{ ...canvasStyle, transform: `scale(${scale})` }}>
            {blocks.map((b) => <StaticBlock key={b.id} block={b} amountText={amountText} />)}
          </div>
        </div>
      </div>
    </Card>
  );
}
