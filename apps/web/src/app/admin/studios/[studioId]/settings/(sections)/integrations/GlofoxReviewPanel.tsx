'use client';

import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { approveSuggestedGlofox, createGlofoxReview, getGlofoxReview, getHiddenLeads, ignoreGlofoxReview, linkGlofoxReview, restoreHiddenLead, type HiddenLead, type ReviewCase } from './glofoxLogin';

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
const CLEAR = new Set(['LINK', 'LINK_DUPLICATES']);
/** Rows shown at a time; the next page loads as you scroll to the bottom (or with the button). */
const PAGE = 10;

/** Loads the next page when the sentinel at the end of a scroll area comes into view. */
function useLoadMore(total: number, shown: number, more: () => void) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || shown >= total) return;
    const io = new IntersectionObserver((entries) => { if (entries[0]?.isIntersecting) more(); }, { root: scroller.current, rootMargin: '120px' });
    io.observe(el);
    return () => io.disconnect();
  }, [total, shown, more]);
  return { scroller, sentinel };
}

/**
 * People the import skipped because they matched more than one lead. Nothing changes until you approve:
 * link them to the right lead (and optionally hide the duplicate), create them as a separate person, or ignore them.
 * Hiding never deletes — and is only offered for a duplicate with no messages and no contact history.
 */
export function GlofoxReviewPanel({ studioId }: { studioId: string }) {
  const [cases, setCases] = useState<ReviewCase[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [hide, setHide] = useState<Record<string, Set<string>>>({});
  const [shown, setShown] = useState(PAGE);
  const total = cases?.length ?? 0;
  const { scroller, sentinel } = useLoadMore(total, shown, () => setShown((n) => n + PAGE));

  async function load() {
    setBusy('load'); setError(null);
    const r = await getGlofoxReview(studioId);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    setCases(r.cases);
    setShown(PAGE);
    setPick(Object.fromEntries(r.cases.filter((c) => c.suggestedLeadId).map((c) => [c.glofoxId, c.suggestedLeadId as string])));
    // Duplicates that are safe to hide start unchecked: hiding is always an explicit choice.
    setHide({});
  }

  const drop = (id: string) => setCases((cs) => (cs ?? []).filter((c) => c.glofoxId !== id));

  async function act(id: string, run: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(id); setError(null);
    const r = await run();
    setBusy(null);
    if (!r.ok) { setError(r.error ?? 'That didn’t work.'); return; }
    toast(done, 'success'); drop(id);
  }

  async function approveAll() {
    setBusy('all'); setError(null);
    const r = await approveSuggestedGlofox(studioId);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    toast(`Linked ${r.linked} ${r.linked === 1 ? 'person' : 'people'}`, 'success');
    await load();
  }

  if (cases === null) {
    return (
      <div className="rounded-xl border border-[var(--border-default)] p-4 text-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium text-[var(--text-primary)]">Skipped people</p>
            <p className="mt-0.5 text-[var(--text-secondary)]">People in Glofox who matched more than one of your leads are skipped until you decide. Nothing changes until you approve.</p>
          </div>
          <Button variant="outline" size="sm" loading={busy === 'load'} onClick={load}>Review skipped people</Button>
        </div>
        {error && <p role="alert" className="mt-2 text-[13px] font-medium text-red-600 dark:text-red-400">{error}</p>}
      </div>
    );
  }

  const clear = cases.filter((c) => CLEAR.has(c.kind) && c.suggestedLeadId).length;
  return (
    <div className="rounded-xl border border-[var(--border-default)] p-4 text-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium text-[var(--text-primary)]">{cases.length === 0 ? 'Nobody needs review' : `${cases.length} ${cases.length === 1 ? 'person needs' : 'people need'} review`}</p>
        <div className="flex gap-2">
          {clear > 0 && <Button size="sm" loading={busy === 'all'} onClick={approveAll}>Approve {clear} clear {clear === 1 ? 'match' : 'matches'}</Button>}
          <Button variant="ghost" size="sm" onClick={() => setCases(null)}>Close</Button>
        </div>
      </div>
      {clear > 0 && <p className="mt-1 text-[13px] text-[var(--text-secondary)]">“Clear matches” means an existing lead has exactly the same full name. It only links them. It never hides or deletes anything.</p>}
      {error && <p role="alert" className="mt-2 text-[13px] font-medium text-red-600 dark:text-red-400">{error}</p>}

      <p className="mt-2 text-[13px] text-[var(--text-secondary)]">{cases.length > PAGE ? `Showing ${Math.min(shown, cases.length)} of ${cases.length} — scroll for more.` : null}</p>
      <div ref={scroller} className="mt-1 max-h-[70vh] space-y-3 overflow-y-auto pr-1">
        {cases.slice(0, shown).map((c) => {
          const chosen = pick[c.glofoxId];
          const hidden = hide[c.glofoxId] ?? new Set<string>();
          const working = busy === c.glofoxId;
          return (
            <div key={c.glofoxId} className="rounded-lg border border-[var(--border-default)] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[var(--text-primary)]">{c.name || 'Unnamed'}</span>
                <Badge tone="neutral">Glofox: {c.glofoxStatus.toLowerCase() || '—'}</Badge>
                <span className="text-[13px] text-[var(--text-secondary)]">joined {day(c.joined)} · {c.email || 'no email'} · {c.phone || 'no phone'}</span>
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{c.why}</p>

              <div role="radiogroup" aria-label={`Which lead is ${c.name}?`} className="mt-2 space-y-1.5">
                {c.candidates.map((l) => {
                  const selected = chosen === l.id;
                  return (
                    <div key={l.id} className="flex flex-wrap items-center gap-2 rounded-md bg-[var(--bg-subtle,transparent)] px-2 py-1.5">
                      <label className="flex min-w-0 flex-1 items-center gap-2">
                        <input type="radio" name={`pick-${c.glofoxId}`} checked={selected} onChange={() => setPick((p) => ({ ...p, [c.glofoxId]: l.id }))} />
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{l.name || '(no name)'}</span>
                          <span className="text-[var(--text-secondary)]"> · {l.status.replace('_', ' ')} · {l.source || 'unknown source'} · added {day(l.dated)}{l.conversations > 0 ? ` · ${l.conversations} conversation${l.conversations > 1 ? 's' : ''}` : ''}{l.id === c.suggestedLeadId ? ' · suggested' : ''}</span>
                        </span>
                      </label>
                      {!selected && chosen && (
                        l.canHide ? (
                          <label className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
                            <input type="checkbox" checked={hidden.has(l.id)} onChange={(e) => setHide((h) => { const n = new Set(h[c.glofoxId] ?? []); if (e.target.checked) n.add(l.id); else n.delete(l.id); return { ...h, [c.glofoxId]: n }; })} />
                            Hide this duplicate
                          </label>
                        ) : (
                          <span className="text-[12px] text-[var(--text-secondary)]">has history — can’t hide</span>
                        )
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" disabled={!chosen} loading={working} onClick={() => act(c.glofoxId, () => linkGlofoxReview(studioId, { glofoxId: c.glofoxId, leadId: chosen as string, hideLeadIds: [...hidden] }), hidden.size ? 'Linked and hid the duplicate' : 'Linked')}>
                  Link to selected{hidden.size ? ` + hide ${hidden.size}` : ''}
                </Button>
                <Button variant="outline" size="sm" disabled={working} onClick={() => act(c.glofoxId, () => createGlofoxReview(studioId, c.glofoxId), 'Created as a separate person')}>Create as new person</Button>
                <Button variant="ghost" size="sm" disabled={working} onClick={() => act(c.glofoxId, () => ignoreGlofoxReview(studioId, c.glofoxId), 'Ignored — you won’t be asked again')}>Ignore</Button>
              </div>
            </div>
          );
        })}
        {shown < cases.length && (
          <div ref={sentinel} className="flex justify-center py-2">
            <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, cases.length - shown)} more</Button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Duplicates you hid from the review. Hiding never deletes — here you can bring any of them back. They return exactly as
 * they were, with their original date and history.
 */
export function GlofoxHiddenPanel({ studioId }: { studioId: string }) {
  const [list, setList] = useState<HiddenLead[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const { scroller, sentinel } = useLoadMore(list?.length ?? 0, shown, () => setShown((n) => n + PAGE));

  async function load() {
    setBusy('load'); setError(null);
    const r = await getHiddenLeads(studioId);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    setShown(PAGE);
    setList(r.leads);
  }

  async function restore(id: string) {
    setBusy(id); setError(null);
    const r = await restoreHiddenLead(studioId, id);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    toast('Lead restored', 'success');
    setList((l) => (l ?? []).filter((x) => x.id !== id));
  }

  if (list === null) {
    return (
      <div className="rounded-xl border border-[var(--border-default)] p-4 text-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium text-[var(--text-primary)]">Hidden duplicates</p>
            <p className="mt-0.5 text-[var(--text-secondary)]">Duplicate leads you hid are kept, not deleted. You can bring any of them back.</p>
          </div>
          <Button variant="outline" size="sm" loading={busy === 'load'} onClick={load}>Show hidden leads</Button>
        </div>
        {error && <p role="alert" className="mt-2 text-[13px] font-medium text-red-600 dark:text-red-400">{error}</p>}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--border-default)] p-4 text-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium text-[var(--text-primary)]">{list.length === 0 ? 'No hidden leads' : `${list.length} hidden ${list.length === 1 ? 'lead' : 'leads'}`}</p>
        <Button variant="ghost" size="sm" onClick={() => setList(null)}>Close</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] font-medium text-red-600 dark:text-red-400">{error}</p>}
      <div ref={scroller} className="mt-2 max-h-[50vh] space-y-1.5 overflow-y-auto pr-1">
        {list.slice(0, shown).map((l) => (
          <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5">
            <span className="min-w-0 truncate">
              <span className="font-medium">{l.name || '(no name)'}</span>
              <span className="text-[var(--text-secondary)]"> · {l.status.replace('_', ' ')} · {l.source || 'unknown source'} · hidden {day(l.hiddenAt)}{l.email ? ` · ${l.email}` : ''}</span>
            </span>
            <Button variant="outline" size="sm" loading={busy === l.id} onClick={() => restore(l.id)}>Restore</Button>
          </div>
        ))}
        {shown < list.length && (
          <div ref={sentinel} className="flex justify-center py-2">
            <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</Button>
          </div>
        )}
      </div>
    </div>
  );
}
