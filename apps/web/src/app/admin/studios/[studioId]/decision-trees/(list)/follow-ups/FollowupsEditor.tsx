'use client';

// The Follow-ups tab: the messages sent automatically when a new lead doesn't reply to the greeting, as a plain vertical list
// (a start line, one card per step, "+ Add step", "Then follow-ups stop."). Everything is edited locally until Save (top bar), which
// replaces the whole list; while there are unsaved changes the top bar says so and leaving the page asks first. A wait must be a whole
// number, 1 or more; a step with nothing to send is refused too. Each wait is counted from the greeting (not from the previous step),
// so moving a step with ↑ ↓ changes its number, not its time.
import { Clock, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/toast';
import type { FollowupStep, MessageTemplate } from '@/lib/types';
import { saveFollowups } from '../actions';
import { FollowupStepCard } from './FollowupStepCard';
import { fromServer, newDraft, sendsEarlierThanPrevious, snapshot, stepErrors, toPayload, type Draft } from './logic';

const FALLBACK = 'Couldn’t save the follow-ups. Try again.';

/** The thin line between two blocks. It sits 24px from the left edge, clear of the cards' rounded corners. */
const Connector = () => <div aria-hidden="true" className="ml-6 h-6 w-px bg-site-ink/20" />;

export function FollowupsEditor({ studioId, initialSteps, templates, templatesError }: {
  studioId: string; initialSteps: FollowupStep[]; templates: MessageTemplate[]; templatesError: boolean;
}) {
  const router = useRouter();
  const nextKey = useRef(initialSteps.length);
  const [steps, setSteps] = useState<Draft[]>(() => initialSteps.map((s, i) => fromServer(s, `s${i}`)));
  const [baseline, setBaseline] = useState(() => snapshot(initialSteps.map((s, i) => fromServer(s, `s${i}`))));
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [announce, setAnnounce] = useState('');
  const lookup = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  const errors = useMemo(() => steps.map((d) => stepErrors(d)), [steps]);
  const invalid = errors.some((e) => e.wait || e.message);
  const dirty = snapshot(steps) !== baseline;
  const newKey = () => `s${nextKey.current++}`;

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
        title: 'Discard changes?', message: 'Your changes to the follow-ups haven’t been saved, and leaving now will lose them.',
        confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger', destructive: true,
      }).then((ok) => { if (ok) router.push(url.pathname + url.search + url.hash); });
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, router]);

  const patch = (key: string, p: Partial<Draft>) => setSteps((cur) => cur.map((d) => (d.key === key ? { ...d, ...p } : d)));

  function add() {
    const key = newKey();
    setSteps((cur) => [...cur, newDraft(key)]);
    // The new step's wait takes focus, so the keyboard lands where the editing starts.
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-step-wait="${key}"]`);
      el?.focus();
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  function move(i: number, dir: 'up' | 'down') {
    const j = dir === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= steps.length) return;
    const key = steps[i]!.key;
    setSteps((cur) => { const c = [...cur]; [c[i], c[j]] = [c[j]!, c[i]!]; return c; });
    setAnnounce(`Step moved to position ${j + 1} of ${steps.length}.`);
    // Moving a card re-inserts it, which drops focus; put it back on the same button (or its neighbour, once at an end).
    requestAnimationFrame(() => {
      const same = document.getElementById(`${key}-${dir}`) as HTMLButtonElement | null;
      (same && !same.disabled ? same : document.getElementById(`${key}-${dir === 'up' ? 'down' : 'up'}`))?.focus();
    });
  }

  function remove(i: number) {
    setSteps((cur) => cur.filter((_, k) => k !== i));
    setAnnounce(`Step ${i + 1} deleted.`);
    requestAnimationFrame(() => document.getElementById('add-step')?.focus()); // the delete button is gone: keep focus on the page
  }

  async function save() {
    if (saving || !dirty) return;
    if (invalid) {
      setTried(true);
      toast('Fix the highlighted steps, then save.', 'error');
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setSaving(true);
    try {
      const r = await saveFollowups(studioId, steps.map((d) => toPayload(d, lookup)));
      if (!r.ok) { toast(r.error || FALLBACK, 'error'); return; }
      // What the API saved is what is shown (an answer without steps means the request is what was saved).
      const saved = r.steps ? r.steps.map((s, i) => fromServer(s, steps[i]?.key ?? newKey())) : steps;
      setSteps(saved);
      setBaseline(snapshot(saved));
      setTried(false);
      toast(saved.length === 0 ? 'Follow-ups turned off' : 'Follow-ups saved');
      router.refresh();
    } catch {
      toast(FALLBACK, 'error');
    } finally { setSaving(false); }
  }

  return (
    <div className="max-w-[760px]">
      <HeaderActions>
        {dirty && <span role="status" className="mr-1 hidden whitespace-nowrap text-[12px] text-[var(--text-secondary)] sm:inline">Unsaved changes</span>}
        <Button loading={saving} disabled={!dirty} onClick={() => void save()}>Save</Button>
      </HeaderActions>
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>

      {steps.length === 0 ? (
        <Card noPadding>
          <EmptyState
            icon={<SiteIcon icon={Clock} className="h-9 w-9 dark:text-zinc-100" />}
            title="No follow-ups yet, so leads who don’t reply won’t get a nudge."
            action={<Button id="add-step" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={add}>Add step</Button>}
          />
        </Card>
      ) : (
        <div>
          <div className="flex items-center gap-3 pl-[19px] text-[14px] text-site-ink/60">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full border-[1.5px] border-site-ink/40" />
            When a new lead doesn’t reply to the greeting…
          </div>
          {steps.map((d, i) => (
            <Fragment key={d.key}>
              <Connector />
              <FollowupStepCard
                draft={d} index={i} count={steps.length} errors={errors[i]!} showMessageError={tried}
                earlier={sendsEarlierThanPrevious(steps, i)} templates={templates} templatesError={templatesError}
                onChange={(p) => patch(d.key, p)} onMove={(dir) => move(i, dir)} onDelete={() => remove(i)}
              />
            </Fragment>
          ))}
          <Connector />
          <Button id="add-step" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={add}>Add step</Button>
          <Connector />
          <div className="flex items-center gap-3 pl-[19px] text-[14px] text-site-ink/60">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-site-ink/25" />
            Then follow-ups stop.
          </div>
        </div>
      )}
    </div>
  );
}
