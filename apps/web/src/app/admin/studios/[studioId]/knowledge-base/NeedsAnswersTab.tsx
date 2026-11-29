'use client';

// "Questions to answer": what customers asked that the assistant couldn't answer. Answer one and it is added to the instructions.
// Open questions come from the screen (shared with the tab's count); Answered and Dismissed are read on demand (the same endpoint with
// ?status=resolved|dismissed). A card list, 720px at most, like the Settings pages' column.

import { ArrowUpRight, CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fmtDate } from '@/app/admin/leads/data';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FieldError } from '@/components/ui/Label';
import { Tabs } from '@/components/ui/Tabs';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { relativeLong } from '@/lib/datetime';
import { listKnowledgeGaps, type KnowledgeGap } from './actions';
import { friendlyError } from './logic';

export type GapView = 'open' | 'answered' | 'dismissed';
const STATUS = { answered: 'resolved', dismissed: 'dismissed' } as const;
const link = 'rounded font-medium text-site-ink2 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30';

/** "Asked 11 times · last 6 days ago · Priya Nair": the lead links to their page when there is one. */
function Meta({ gap, studioId, verb = 'last' }: { gap: KnowledgeGap; studioId: string; verb?: string }) {
  const when = (verb === 'answered' ? gap.resolvedAt : undefined) || gap.updatedAt || gap.createdAt;
  const asked = gap.timesAsked > 1 ? `Asked ${gap.timesAsked} times` : 'Asked once';
  return (
    <p className="mt-1 text-[14px] leading-5 text-site-ink/60">
      {asked} · {gap.timesAsked > 1 || verb !== 'last' ? `${verb} ` : ''}<span suppressHydrationWarning title={fmtDate(when)}>{relativeLong(when)}</span>
      {gap.leadName && <> · {gap.leadId ? <Link href={`/admin/studios/${studioId}/leads/${gap.leadId}`} className={link}>{gap.leadName}</Link> : gap.leadName}</>}
    </p>
  );
}

const OpenConversation = ({ gap, studioId }: { gap: KnowledgeGap; studioId: string }) => gap.conversationId ? (
  <Link href={`/admin/studios/${studioId}/inbox?conversationId=${encodeURIComponent(gap.conversationId)}`} className={`${link} inline-flex items-center gap-1 text-[14px]`}>
    Open conversation<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
  </Link>
) : null;

function OpenCard({ gap, studioId, onAnswer, onDismiss }: { gap: KnowledgeGap; studioId: string; onAnswer: (g: KnowledgeGap, text: string) => Promise<string | null>; onDismiss: (g: KnowledgeGap) => void }) {
  const [answering, setAnswering] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!text.trim()) { setError('Enter an answer first.'); return; }
    setSaving(true);
    setError('');
    let err: string | null;
    try { err = await onAnswer(gap, text.trim()); } catch (e) { err = friendlyError(e); }
    setSaving(false);
    if (err) { setError(err); return; }
    toast('Added to your instructions');
  }

  return (
    <Card>
      <p className="text-[16px] font-medium leading-6 text-site-ink2">{gap.question}</p>
      <Meta gap={gap} studioId={studioId} />
      {answering ? (
        <div className="mt-3 space-y-2">
          <Textarea
            autoFocus rows={3} aria-label={`Answer to: ${gap.question}`} aria-invalid={!!error || undefined} value={text}
            onChange={(e) => { setText(e.target.value); setError(''); }}
            placeholder="Type the answer here. It’s added to your instructions exactly as written."
          />
          {error && <div role="alert"><FieldError message={error} /></div>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => { setAnswering(false); setText(''); setError(''); }}>Cancel</Button>
            <Button size="sm" loading={saving} onClick={() => void submit()}>Add answer</Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2">
          <Button size="sm" variant="secondary" onClick={() => setAnswering(true)}>Answer</Button>
          <Button size="sm" variant="ghost" onClick={() => onDismiss(gap)}>Dismiss</Button>
          <span className="ml-auto"><OpenConversation gap={gap} studioId={studioId} /></span>
        </div>
      )}
    </Card>
  );
}

function HistoryCard({ gap, studioId, view }: { gap: KnowledgeGap; studioId: string; view: 'answered' | 'dismissed' }) {
  return (
    <Card>
      <p className="text-[16px] font-medium leading-6 text-site-ink2">{gap.question}</p>
      <Meta gap={gap} studioId={studioId} verb={view === 'answered' ? 'answered' : 'dismissed'} />
      {view === 'answered' && gap.answer && (
        <p className="mt-3 whitespace-pre-wrap rounded-[12px] bg-site-ink/[.04] px-3.5 py-2.5 text-[15px] leading-6 text-site-ink2">{gap.answer}</p>
      )}
      {gap.conversationId && <div className="mt-3"><OpenConversation gap={gap} studioId={studioId} /></div>}
    </Card>
  );
}

function History({ studioId, view }: { studioId: string; view: 'answered' | 'dismissed' }) {
  const [rows, setRows] = useState<KnowledgeGap[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setRows(null); setError(null);
    void (async () => {
      try {
        const r = await listKnowledgeGaps(studioId, STATUS[view]);
        if (!live) return;
        if (!r.ok) setError(friendlyError(r.error)); else setRows(r.gaps ?? []);
      } catch (e) { if (live) setError(friendlyError(e)); }
    })();
    return () => { live = false; };
  }, [studioId, view, n]);

  if (error) return <Card noPadding><ErrorState compact title="Couldn’t load these questions" error={new Error(error)} onRetry={() => setN((x) => x + 1)} /></Card>;
  if (rows === null) return <div role="status" aria-busy="true" aria-label="Loading questions" className="animate-pulse space-y-3">{[0, 1].map((i) => <div key={i} className="h-24 rounded-2xl bg-site-ink/[.06]" />)}</div>;
  if (rows.length === 0) return <Card noPadding><EmptyState title={view === 'answered' ? 'No answered questions yet.' : 'No dismissed questions.'} /></Card>;
  return <div className="space-y-3">{rows.map((g) => <HistoryCard key={g.id} gap={g} studioId={studioId} view={view} />)}</div>;
}

export function NeedsAnswersTab({ studioId, gaps, error, refreshFailed, onReload, onAnswer, onDismiss, view, onView }: {
  studioId: string;
  gaps: KnowledgeGap[] | null; error: string | null; refreshFailed: boolean; onReload: () => void;
  onAnswer: (g: KnowledgeGap, text: string) => Promise<string | null>; onDismiss: (g: KnowledgeGap) => void;
  view: GapView; onView: (v: GapView) => void;
}) {
  return (
    <div className="max-w-[720px] space-y-4">
      <p className="px-1 text-[15px] leading-6 text-site-ink/70">Questions the assistant couldn’t answer. Answer one and it’s added to your instructions.</p>
      <Tabs<GapView>
        label="Questions" size="sm" value={view} onChange={onView}
        items={[{ key: 'open', label: 'Open', count: gaps?.length }, { key: 'answered', label: 'Answered' }, { key: 'dismissed', label: 'Dismissed' }]}
      />

      {view !== 'open' ? <History studioId={studioId} view={view} /> : error && gaps === null ? (
        <Card noPadding><ErrorState compact title="Couldn’t load your questions" error={new Error(error)} onRetry={onReload} /></Card>
      ) : gaps === null ? null : gaps.length === 0 ? (
        <Card noPadding>
          <EmptyState icon={<CircleCheck />} title="All caught up." description="No unanswered questions right now." />
        </Card>
      ) : (
        <>
          {refreshFailed && <p role="status" className="px-1 text-[14px] text-site-ink/60">Couldn’t refresh the list. We’ll try again in a moment.</p>}
          <div className="space-y-3">
            {gaps.map((g) => <OpenCard key={g.id} gap={g} studioId={studioId} onAnswer={onAnswer} onDismiss={onDismiss} />)}
          </div>
        </>
      )}
    </div>
  );
}
