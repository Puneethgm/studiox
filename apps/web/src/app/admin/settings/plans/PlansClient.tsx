'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { isMockMode } from '@/lib/mock/mockFetch';
import { LoadBox } from '../LoadBox';
import { SectionHeader } from '../SectionHeader';
import { useDiscardGuard } from '../useDiscardGuard';
import { saveDemoPlans } from './demo-actions';
import { EditPanel } from './EditPanel';
import { PREVIEW_BOX, PREVIEW_GRID, columns } from './grid';
import { changesBetween, newDraft, previousPrice, setPopular, toDraft, toPlan, validate, type Draft, type Plan } from './logic';
import { PlanPreview } from './PlanPreview';
import { useAfterClick } from './useAfterClick';

export type { Plan };

/** Show the cards first, edit the selected one below, and offer to save only when something changed. */
export function PlansClient({ initial }: { initial: Plan[] | null }) {
  const router = useRouter();
  const loaded = initial !== null;
  const [saved, setSaved] = useState<Draft[]>(() => (initial ?? []).map((p, i) => toDraft(p, `p${i}`)));
  const [drafts, setDrafts] = useState<Draft[]>(saved);
  const [selectedKey, setSelectedKey] = useState<string | null>(saved[0]?.key ?? null);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set()); // "{plan}.name" / ".price": its message may show
  const [saving, setSaving] = useState(false);
  const [focusName, setFocusName] = useState(false);
  const seq = useRef(0);
  const nameInput = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);

  const errors = useMemo(() => validate(drafts), [drafts]);
  const { edited, count } = useMemo(() => changesBetween(saved, drafts), [saved, drafts]);
  const dirty = count > 0;
  useDiscardGuard(dirty);

  const selected = drafts.find((d) => d.key === selectedKey) ?? drafts[0];
  const visible = (key: string) => ({
    name: shown.has(`${key}.name`) ? errors[key]?.name : undefined,
    price: shown.has(`${key}.price`) ? errors[key]?.price : undefined,
  });
  // Save is off once a message is on screen. A problem nobody has seen yet leaves it on: pressing it shows the message.
  const blocked = drafts.some((d) => { const v = visible(d.key); return !!(v.name || v.price); });

  useEffect(() => {
    if (!focusName) return;
    nameInput.current?.focus();
    nameInput.current?.select();
    setFocusName(false);
  }, [focusName]);

  const afterClick = useAfterClick();
  const round = useRef(0); // Discard starts a new one, so a message still waiting for its click is dropped
  // A left field may show its message from now on, once any click that took the focus away has landed.
  const reveal = (key: string) => { const at = round.current; afterClick(() => { if (round.current === at) setShown((s) => new Set(s).add(key)); }); };

  const change = (key: string, patch: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  function add() {
    const key = `n${++seq.current}`;
    setDrafts((ds) => [...ds, newDraft(key)]);
    setSelectedKey(key);
    setFocusName(true);
  }

  async function remove(d: Draft) {
    const ok = await confirmDialog({
      title: `Remove ${d.name.trim() || 'this plan'}?`,
      message: 'Businesses on this plan keep it until you change it. It will disappear from the pricing page after you save.',
      confirmLabel: 'Remove', cancelLabel: 'Cancel', plain: true,
    });
    if (!ok) return;
    const at = drafts.findIndex((x) => x.key === d.key);
    const rest = drafts.filter((x) => x.key !== d.key);
    setDrafts(rest);
    setSelectedKey(rest[Math.min(at, rest.length - 1)]?.key ?? null);
  }

  function discard() {
    round.current++;
    setDrafts(saved);
    setShown(new Set());
    if (!saved.some((d) => d.key === selectedKey)) setSelectedKey(saved[0]?.key ?? null);
  }

  async function save() {
    if (!loaded || saving) return;
    if (drafts.length === 0) { toast('Keep at least one plan', 'error'); return; } // an empty list would wipe the pricing page
    const bad = drafts.find((d) => errors[d.key]);
    if (bad) {
      setShown(new Set(drafts.flatMap((d) => [`${d.key}.name`, `${d.key}.price`])));
      setSelectedKey(bad.key);
      setTimeout(() => panel.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setSaving(true);
    const body = drafts.map(toPlan);
    try {
      if (isMockMode()) await saveDemoPlans(body);
      else await api('/api/v1/me/studios/global/plans', { method: 'PUT', json: body }); // api() sends the CSRF header
      const now = body.map((p, i) => ({ ...toDraft(p, drafts[i]!.key), features: drafts[i]!.features, price: drafts[i]!.price.trim() }));
      setSaved(now);
      setDrafts(now);
      setShown(new Set());
      toast('Plans saved');
      router.refresh(); // the rail's plan count
    } catch {
      toast('Couldn’t save the plans. Try again.', 'error');
    } finally {
      setSaving(false);
    }
  }

  const addButton = (
    <Button variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={add} disabled={!loaded || saving}>Add plan</Button>
  );

  return (
    <>
      <SectionHeader
        title="Plans & pricing"
        right={
          <>
            <a href="/pricing" target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[14px] font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink2/30 dark:text-zinc-100">
              View pricing page <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            {addButton}
          </>
        }
      >
        What customers see on the public pricing page and in each business’s billing.
      </SectionHeader>

      {!loaded ? (
        <LoadBox message="Couldn’t load the plans. Try again." />
      ) : !selected ? (
        <div className="flex flex-col items-center gap-3 rounded-[14px] border border-[var(--border-default)] bg-white px-6 py-14 text-center shadow-card dark:bg-zinc-900">
          <p className="text-[14px] text-[var(--text-secondary)]">No plans yet.</p>
          {addButton}
        </div>
      ) : (
        <>
          <div className={PREVIEW_BOX}>
            <div role="group" aria-label="Plans, as customers see them" className={PREVIEW_GRID} style={columns(drafts.length)}>
              {drafts.map((d) => {
                const v = visible(d.key);
                return (
                  <PlanPreview key={d.key} draft={d} selected={d.key === selected.key} edited={edited.has(d.key)} invalid={!!(v.name || v.price)}
                    was={previousPrice(saved.find((s) => s.key === d.key), d)} onSelect={() => setSelectedKey(d.key)} />
                );
              })}
            </div>
          </div>
          <div className="mt-4">
            <EditPanel
              key={selected.key}
              draft={selected}
              was={previousPrice(saved.find((s) => s.key === selected.key), selected)}
              errors={visible(selected.key)}
              saving={saving}
              onlyPlan={drafts.length === 1}
              panelRef={panel}
              nameRef={nameInput}
              onChange={(patch) => change(selected.key, patch)}
              onPopular={(on) => setDrafts((ds) => setPopular(ds, selected.key, on))}
              onBlur={(field) => reveal(`${selected.key}.${field}`)}
              onRemove={() => remove(selected)}
            />
          </div>
        </>
      )}

      {/* On a phone the whole document scrolls (not <main>), so nothing can stick there: the bar is fixed instead, over
          this much extra room, so it never covers the last controls. */}
      {loaded && dirty && <div aria-hidden="true" className="h-16 lg:hidden" />}
      {loaded && dirty && (
        // From 1024px it sticks to the bottom of the window while the section runs past it.
        <div className="pointer-events-none z-30 flex justify-center max-lg:fixed max-lg:inset-x-0 max-lg:bottom-4 max-lg:px-3 lg:sticky lg:bottom-4 lg:mt-4">
          <div role="region" aria-label="Unsaved changes" className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full border border-[var(--border-default)] bg-white py-1.5 pl-4 pr-1.5 shadow-[0_10px_30px_rgba(0,0,0,.12)] dark:bg-zinc-900">
            <span role="status" className="mr-1 whitespace-nowrap border-r border-[var(--border-default)] pr-3 text-[14px] text-[var(--text-primary)]">{count} unsaved {count === 1 ? 'change' : 'changes'}</span>
            <Button variant="ghost" onClick={discard} disabled={saving}>Discard</Button>
            <Button onClick={save} loading={saving} disabled={blocked}>{saving ? 'Saving…' : 'Save changes'}</Button>
          </div>
        </div>
      )}
    </>
  );
}
