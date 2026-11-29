'use client';

// The Knowledge base screen (27): what the business's AI assistant knows. One state holder for the three tabs and the sheets.
//
// Saving: the greeting, the instructions and the document list are one document on the API (PATCH of the business), so they are
// saved together, debounced, with the indicator on the card that was edited. Tone, style profile, relearn interval and programme date
// have their own endpoints and save inside their tab. Whether the API takes a single field of the knowledge base is unverified, so
// every save still sends all three (see the report); the re-embed that follows is watched in the status strip, not a pop-up.
// All calls to the API run in Server Actions (actions.ts, kbActions.ts), so in demo mode reads and writes share one memory.

import { MessageCircle } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
// Shared with RangePicker's top-bar pill once Payments is ported — kept local for now so this
// screen doesn't depend on the still-unported admin/payments module.
const topPill = 'max-w-[46vw] gap-0 px-3 sm:max-w-none sm:gap-2 sm:px-3.5';
import { HeaderActions } from '@/components/HeaderActions';
import { Button } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { toast } from '@/components/ui/toast';
import { useUnsavedWarning } from '@/lib/useUnsavedWarning';
import { updateKnowledgeBase, type KnowledgeGap } from './actions';
import { InstructionsTab, type Edited } from './InstructionsTab';
import { getSyncStatus, loadKnowledge } from './kbActions';
import { friendlyError, sameName, type KBFile } from './logic';
import { NeedsAnswersTab, type GapView } from './NeedsAnswersTab';
import { ReplyStyleTab, type Tone } from './ReplyStyleTab';
import { StatusStrip, type SyncState } from './StatusStrip';
import { TestChatSheet } from './TestChatSheet';
import { UndoBar } from './UndoBar';
import { UploadDialog } from './UploadDialog';
import { useAutosave } from './useAutosave';
import { useGaps } from './useGaps';
import { ViewTextSheet } from './ViewTextSheet';

export interface KbStudio {
  id: string; slug: string; name: string; aiOn: boolean;
  greeting: string; instructions: string; files: KBFile[];
  tone: Tone; styleProfile: string; styleUpdatedAt?: string; intervalMinutes: number; programStartDate: string;
}
type Tab = 'instructions' | 'needs-answers' | 'style';
const STALE = 'An answer was just added to your instructions. Reload the page before editing, so it isn’t overwritten.';

export function KnowledgeBase({ studio, initialGaps, initialSync }: { studio: KbStudio; initialGaps: KnowledgeGap[] | null; initialSync: { status: string; updatedAt: string | null } | null }) {
  const sp = useSearchParams();
  const t = sp.get('tab');
  const tab: Tab = t === 'needs-answers' || t === 'style' ? t : 'instructions';
  const show = sp.get('show');
  const gapView: GapView = show === 'answered' || show === 'dismissed' ? show : 'open';
  /** Put a value in the address without asking the server for the page again (state must be null for Next to sync useSearchParams). */
  function setParams(patch: Record<string, string | null>) {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(patch)) { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); }
    window.history.replaceState(null, '', url);
  }

  const [greeting, setGreeting] = useState(studio.greeting);
  const [instructions, setInstructions] = useState(studio.instructions);
  const [files, setFiles] = useState<KBFile[]>(studio.files);
  const [edited, setEdited] = useState<Edited>('instructions');
  const [stale, setStale] = useState(false);
  const staleRef = useRef(false);
  const embedded = useRef(JSON.stringify([studio.instructions, studio.files])); // what the server last embedded (the greeting is not part of it)

  // ── the status strip's live "Updating… / Up to date / Couldn't update"
  const [sync, setSync] = useState<SyncState>(!initialSync ? 'unknown' : initialSync.status === 'complete' ? 'ok' : initialSync.status === 'error' ? 'error' : 'updating');
  const [syncAt, setSyncAt] = useState<string | null>(initialSync?.updatedAt ?? null);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);

  /** After a save that changes what is embedded: poll the sync status until it reports done (first at 1.2s, then every 2s, every 10s after two minutes). */
  const watchSync = useCallback((baselineMs: number) => {
    clearTimeout(syncTimer.current);
    setSync('updating');
    let n = 0;
    let sawRunning = false;
    const tick = async () => {
      const r = await getSyncStatus(studio.id).catch(() => null);
      if (!alive.current) return;
      if (r?.ok) {
        const { status, updatedAt } = r.data;
        const at = updatedAt ? Date.parse(updatedAt) : 0;
        if (status === 'error' && at >= baselineMs) { setSync('error'); setSyncAt(updatedAt); toast('Couldn’t update your knowledge base. Try saving again.', 'error'); return; }
        if (status === 'complete' && at >= baselineMs) { setSync('ok'); setSyncAt(updatedAt); return; }
        if (status !== 'complete' && status !== 'error') sawRunning = true;
        // An older "complete" and nothing running for ~15 seconds: this save changed nothing that is embedded.
        if (status === 'complete' && !sawRunning && n >= 6) { setSync('ok'); setSyncAt(updatedAt); return; }
      }
      n += 1;
      syncTimer.current = setTimeout(() => void tick(), n < 60 ? 2000 : 10000);
    };
    syncTimer.current = setTimeout(() => void tick(), 1200);
  }, [studio.id]);

  useEffect(() => {
    alive.current = true;
    if (sync === 'updating') watchSync(0);
    return () => { alive.current = false; clearTimeout(syncTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  // ── greeting + instructions + documents
  const save = useAutosave({ greeting, instructions, files }, async (v) => {
    if (staleRef.current) return STALE;
    const r = await updateKnowledgeBase(studio.id, studio.slug, v.instructions, 'all', v.files, v.greeting);
    if (!r.ok) return friendlyError(r.error);
    const now = JSON.stringify([v.instructions, v.files]);
    if (now !== embedded.current) { embedded.current = now; watchSync(Date.now() - 5000); }
    return null;
  });
  useUnsavedWarning(save.dirty || save.status === 'saving');

  const editGreeting = (v: string) => { setEdited('greeting'); setGreeting(v); };
  const editInstructions = (v: string) => { setEdited('instructions'); setInstructions(v); };
  const addFile = (f: KBFile, replace: boolean) => {
    setEdited('files');
    setFiles((prev) => {
      const i = replace ? prev.findIndex((x) => sameName(x.name, f.name)) : -1;
      return i >= 0 ? prev.map((x, j) => (j === i ? { ...f, platform: x.platform } : x)) : [...prev, f];
    });
  };
  const removeFile = (i: number) => { setEdited('files'); setFiles((prev) => prev.filter((_, j) => j !== i)); };
  const setTopic = (i: number, platform: string) => { setEdited('files'); setFiles((prev) => prev.map((f, j) => (j === i ? { ...f, platform } : f))); };
  const setText = (i: number, text: string) => { setEdited('files'); setFiles((prev) => prev.map((f, j) => (j === i ? { ...f, text } : f))); };

  // ── questions to answer
  const gaps = useGaps(studio.id, initialGaps, {
    before: () => save.flush(),
    // The server has appended the answer to the instructions: read them back (and rebase the autosave on them), or the next save would overwrite it.
    after: async () => {
      const r = await loadKnowledge(studio.id).catch(() => null);
      if (r?.ok) {
        const d = r.data;
        setGreeting(d.greetingMessage); setInstructions(d.knowledgeBase); setFiles(d.files);
        embedded.current = JSON.stringify([d.knowledgeBase, d.files]);
        save.rebase({ greeting: d.greetingMessage, instructions: d.knowledgeBase, files: d.files });
        watchSync(Date.now() - 5000);
      } else { staleRef.current = true; setStale(true); }
    },
  });

  // ── sheets and dialogs
  const [chatOpen, setChatOpen] = useState(false);
  // Stable on purpose: a Dialog re-registers Escape whenever its onClose changes, which would put this sheet above one opened on top of it.
  const closeChat = useCallback(() => setChatOpen(false), []);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const viewed = viewing === null ? null : files[viewing] ?? null;

  const open = gaps.gaps?.length;
  return (
    <div className="space-y-5 pb-4">
      <HeaderActions>
        <Button variant="secondary" className={topPill} aria-label="Test chat" leftIcon={<MessageCircle className="h-4 w-4 shrink-0" />} onClick={() => setChatOpen(true)}>
          <span className="hidden sm:inline">Test chat</span>
        </Button>
      </HeaderActions>

      <p className="px-2 pt-5 text-[14px] leading-5 text-site-ink/70">What your AI assistant knows about {studio.name}: your instructions, documents and answers.</p>

      <StatusStrip aiOn={studio.aiOn} documents={files.length} updatedAt={syncAt} sync={sync} onRetry={() => void save.retry()} />

      <Tabs<Tab>
        size="lg" label="Knowledge base sections" value={tab} onChange={(k) => setParams({ tab: k })}
        items={[
          { key: 'instructions', label: 'Instructions and documents' },
          { key: 'needs-answers', label: 'Questions to answer', count: open ? open : undefined },
          { key: 'style', label: 'Reply style' },
        ]}
      />

      {/* All three stay mounted (just hidden), so a half-typed answer or a scroll position survives a switch of tab. */}
      <div hidden={tab !== 'instructions'}>
        <InstructionsTab
          studioId={studio.id} businessName={studio.name}
          greeting={greeting} onGreeting={editGreeting} instructions={instructions} onInstructions={editInstructions} files={files}
          status={save.status} edited={edited} onRetry={() => void save.retry()} stale={stale}
          onAddFiles={() => setUploadOpen(true)} onView={setViewing} onRemove={removeFile} onTopic={setTopic}
          programStartDate={studio.programStartDate}
        />
      </div>
      <div hidden={tab !== 'needs-answers'}>
        <NeedsAnswersTab
          studioId={studio.id} gaps={gaps.gaps} error={gaps.error} refreshFailed={gaps.refreshFailed} onReload={() => void gaps.reload()}
          onAnswer={gaps.answer} onDismiss={gaps.dismiss} view={gapView} onView={(v) => setParams({ show: v === 'open' ? null : v })}
        />
      </div>
      <div hidden={tab !== 'style'}>
        <ReplyStyleTab studioId={studio.id} tone={studio.tone} styleProfile={studio.styleProfile} styleUpdatedAt={studio.styleUpdatedAt} intervalMinutes={studio.intervalMinutes} />
      </div>

      <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} studioId={studio.id} existing={files} onAdd={addFile} />
      <ViewTextSheet file={viewed} onClose={() => setViewing(null)} onSave={(text) => { if (viewing !== null) setText(viewing, text); }} />
      <TestChatSheet
        open={chatOpen} onClose={closeChat} studioId={studio.id} files={files}
        onSource={(name) => { const i = files.findIndex((f) => sameName(f.name, name)); if (i >= 0) setViewing(i); }}
      />
      <UndoBar message={gaps.undo ? 'Question dismissed' : null} onUndo={gaps.undoDismiss} />
    </div>
  );
}
