'use client';

// Editing or adding one step. The form keeps every condition type's own value, sends only the current one, and can ask for keyword
// suggestions (shown as AI chips until typed by hand). If the session dies while it's open, the form is kept for the next sign-in.
import { CornerDownRight, Loader2, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { TokenChips, useTokenInsert } from '@/components/messages/TokenChips';
import { FOLLOWUP_TOKENS } from '@/components/messages/tokens';
import { Button } from '@/components/ui/Button';
import { ChipInput } from '@/components/ui/ChipInput';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api';
import { onSessionExpiring, saveDraft } from '@/lib/sessionGuard';
import { LEAD_STATUSES, LEAD_STATUS_LABELS, type ConditionType, type DecisionTree, type NodeAction } from '@/lib/types';
import { ACTION_ICONS } from './blocks';
import {
  ACTIONS, ACTION_LABELS, CONDITIONS, CONDITION_LABELS, INTENTS, MOODS, addKeywords, findEntry, flatten, formErrors, formSnapshot, humanise,
  mergeSuggestions, missingPositions, newNodePosition, onlyAi, payloadFrom, positionsOf, serverErrors, siblingsOf, type FieldKey, type StepErrors, type StepForm,
} from './logic';
import { FieldName, PanelShell } from './PanelShell';
import { treeApi } from './treeCalls';

/** What the panel is open on. `base` is what's saved (to tell whether anything changed); `form` is what the fields start with. */
export interface StepTarget { key: number; nodeId: string | null; parentId: string | null; base: StepForm; form: StepForm }

export interface StepDraft { v: 2; nodeId: string | null; parentId: string | null; form: StepForm }
export const draftKey = (treeId: string) => `decision-tree-node:${treeId}`;

const INPUT = 'text-[14px]';
const AREA = 'min-h-0 resize-y text-[14px]';
const NOT_SET_UP = 'AI suggestions aren’t set up for this business yet.';

export function NodePanel({ studioId, tree, target, sheet, superAdmin, onDirty, onClose, onSaved, onDelete }: {
  studioId: string; tree: DecisionTree; target: StepTarget; sheet: boolean; superAdmin: boolean;
  onDirty: (dirty: boolean) => void; onClose: () => void;
  /** Saved: the tree as it is now, the step's id, and the form that was sent. */
  onSaved: (fresh: DecisionTree | null, id: string | null, sent: StepForm) => void;
  onDelete: (id: string) => void;
}) {
  const [form, setForm] = useState(target.form);
  const [pending, setPending] = useState('');
  const [errors, setErrors] = useState<StepErrors>({});
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [aiOff, setAiOff] = useState(false);
  const entry = target.nodeId ? findEntry(tree.nodes, target.nodeId) : undefined;
  const node = entry?.node;
  const parentId = entry ? entry.parentId : target.parentId;
  const parentName = parentId ? findEntry(tree.nodes, parentId)?.node.label || 'Untitled step' : null;
  const formId = useId(), keywordsId = useId();
  const root = useRef<HTMLFormElement>(null);
  const messageBox = useRef<HTMLTextAreaElement>(null);

  const set = (change: Partial<StepForm>, cleared?: FieldKey) => {
    setForm((f) => ({ ...f, ...change }));
    if (cleared) setErrors((e) => ({ ...e, [cleared]: undefined }));
  };
  const insert = useTokenInsert(messageBox, form.message, (message) => set({ message }, 'message'));

  const dirty = formSnapshot(form) !== formSnapshot(target.base) || pending.trim() !== '';
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  useEffect(() => onSessionExpiring(() => {
    const kept = pending.trim() ? { ...form, keywords: addKeywords(form.keywords, pending).chips } : form;
    saveDraft<StepDraft>(draftKey(tree.id), { v: 2, nodeId: target.nodeId, parentId, form: kept });
  }), [form, pending, tree.id, target.nodeId, parentId]);

  // A new step starts in its Name box. (After a tick: the menu that opened the panel hands focus back to its button first.)
  const isNew = target.nodeId === null;
  useEffect(() => {
    if (!isNew) return;
    const t = setTimeout(() => root.current?.querySelector<HTMLElement>('[data-field="label"]')?.focus(), 80);
    return () => clearTimeout(t);
  }, [isNew]);

  // ───────── AI keywords ─────────
  const latest = useRef(form);
  latest.current = form;
  const asked = useRef(0);
  // The name and reply already dealt with: opening a step suggests nothing until one of them changes.
  const seen = useRef(`${target.form.label}\n${target.form.message}`);

  async function suggest(auto: boolean) {
    const { label, message } = latest.current;
    if (!label.trim()) return;
    const mine = ++asked.current;
    seen.current = `${label}\n${message}`;
    setSuggesting(true);
    try {
      const reply = await treeApi<{ keywords?: unknown } | undefined>(`/api/v1/studios/${studioId}/decision-trees/suggest-keywords`, { method: 'POST', json: { label, replyTemplate: message } });
      if (mine !== asked.current) return;
      if (!Array.isArray(reply?.keywords)) { toast('Couldn’t suggest keywords. Try again.', 'error'); return; }
      setAiOff(false);
      // An automatic suggestion never lands on a box the person has typed in since it was asked for.
      setForm((f) => (auto && !onlyAi(f.keywords) ? f : { ...f, keywords: mergeSuggestions(f.keywords, reply.keywords) }));
      setErrors((e) => ({ ...e, keywords: undefined }));
    } catch (e) {
      if (mine !== asked.current) return;
      const notSetUp = e instanceof Error && /no AI key configured/i.test(e.message);
      setAiOff(notSetUp);
      toast(notSetUp ? NOT_SET_UP : 'Couldn’t suggest keywords. Try again.', 'error');
    } finally {
      if (mine === asked.current) setSuggesting(false);
    }
  }

  // On its own: only while the box is empty or all AI chips, 900ms after the name or the reply stops changing.
  useEffect(() => {
    if (form.conditionType !== 'keyword' || !onlyAi(form.keywords)) return;
    if (!form.label.trim()) {
      asked.current++;
      setSuggesting(false);
      seen.current = '';
      if (form.keywords.length) setForm((f) => ({ ...f, keywords: [] }));
      return;
    }
    if (`${form.label}\n${form.message}` === seen.current) return;
    const t = setTimeout(() => void suggest(true), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- suggest() reads the latest form itself
  }, [form.label, form.message, form.conditionType, form.keywords]);

  // ───────── Saving ─────────
  const focusFirst = (found: StepErrors) => setTimeout(() => {
    const first = (['label', 'keywords', 'link', 'target', 'message'] as FieldKey[]).find((k) => found[k]);
    if (first) root.current?.querySelector<HTMLElement>(first === 'keywords' ? `[id="${keywordsId}"]` : `[data-field="${first}"]`)?.focus();
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    // A word still in the keyword box counts.
    const sent = pending.trim() ? { ...form, keywords: addKeywords(form.keywords, pending).chips } : form;
    setForm(sent);
    setPending('');
    const found = formErrors(sent);
    setErrors(found);
    if (Object.keys(found).length) { focusFirst(found); return; }
    setSaving(true);
    asked.current++;
    setSuggesting(false);
    const base = `/api/v1/studios/${studioId}/decision-trees/${tree.id}`;
    const payload = payloadFrom(sent, node);
    const before = new Set(flatten(tree.nodes).map((x) => x.node.id));
    let made: { id?: string } | undefined;
    try {
      if (node) await treeApi(`${base}/nodes/${node.id}`, { method: 'PATCH', json: { ...payload, sortOrder: node.sortOrder } });
      else {
        const at = new Map([...positionsOf(tree.nodes), ...missingPositions(tree.nodes)]);
        const spot = newNodePosition(tree.nodes ?? [], parentId, at);
        made = await treeApi<{ id?: string } | undefined>(`${base}/nodes`, {
          method: 'POST', json: { ...payload, sortOrder: siblingsOf(tree.nodes, parentId).length, parentId, positionX: spot.x, positionY: spot.y },
        });
      }
    } catch (err) {
      const { fields, other } = serverErrors(err instanceof ApiError ? err.details : undefined);
      setErrors(fields);
      if (Object.keys(fields).length) focusFirst(fields);
      else toast(other[0] || 'Couldn’t save the step. Try again.', 'error');
      setSaving(false);
      return;
    }
    toast(node ? 'Step saved' : 'Step added');
    try {
      const fresh = await treeApi<DecisionTree>(base);
      const added = flatten(fresh.nodes).map((x) => x.node).filter((n) => !before.has(n.id));
      const id = node?.id ?? added.find((n) => n.id === made?.id)?.id ?? added.find((n) => n.label === payload.label)?.id ?? null;
      onSaved(fresh, id, sent);
    } catch {
      // It is saved; only the re-read failed.
      toast('Saved, but the tree couldn’t be reloaded. Refresh the page to see it.', 'error');
      onSaved(null, node?.id ?? null, sent);
    } finally {
      setSaving(false);
    }
  }

  // ───────── The form ─────────
  const messageField = (label: string, rows: number, extra?: { hint?: string; placeholder?: string }) => (
    <div className="space-y-2">
      <Field label={<FieldName>{label}</FieldName>} hint={extra?.hint} error={errors.message}>
        {(id, d) => <Textarea id={id} aria-describedby={d} data-field="message" ref={messageBox} rows={rows} className={AREA} placeholder={extra?.placeholder} invalid={!!errors.message} value={form.message} onChange={(e) => set({ message: e.target.value }, 'message')} />}
      </Field>
      {/* No "Insert" label here: the three chips fit one line in the 320–360px panel. */}
      <TokenChips tokens={FOLLOWUP_TOKENS} onInsert={insert} className="[&>span:first-child]:sr-only" />
    </div>
  );
  const hasAi = form.keywords.some((c) => c.ai);
  const ActionIcon = ACTION_ICONS[form.action] ?? ACTION_ICONS.reply;

  const footer = (
    <div className="flex w-full items-center justify-between gap-2">
      {node
        ? <button type="button" disabled={saving} onClick={() => onDelete(node.id)} className="rounded text-[14px] font-medium text-red-600 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:opacity-50">Delete step</button>
        : <span />}
      <span className="flex gap-2">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" form={formId} disabled={saving}>{saving ? 'Saving…' : 'Save step'}</Button>
      </span>
    </div>
  );

  return (
    <PanelShell sheet={sheet} title={isNew ? 'New step' : 'Edit step'} onClose={() => { if (!saving) onClose(); }} closeDisabled={saving} footer={footer}>
      <form id={formId} ref={root} noValidate onSubmit={save} className="space-y-3.5">
        <p className="flex items-center gap-1.5 text-[13px] text-site-ink/60">
          <CornerDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">{parentName ? `Under: ${parentName}` : 'First step after Start'}</span>
        </p>
        <Field label={<FieldName>Name</FieldName>} error={errors.label}>
          {(id, d) => (
            <Input id={id} aria-describedby={d} data-field="label" required fieldSize="dense" className={INPUT} placeholder="e.g. Asked about prices" autoComplete="off" invalid={!!errors.label}
              value={form.label} onChange={(e) => set({ label: e.target.value }, 'label')} onBlur={() => { if (!form.label.trim()) setErrors((x) => ({ ...x, label: 'Enter a name' })); }} />
          )}
        </Field>
        <Field label={<FieldName>When the message…</FieldName>}>
          {(id) => (
            <Select id={id} fieldSize="dense" className={INPUT} value={form.conditionType} onChange={(e) => set({ conditionType: e.target.value as ConditionType })}>
              {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}
            </Select>
          )}
        </Field>

        {form.conditionType === 'keyword' && (
          <div>
            <label htmlFor={keywordsId} className="mb-1.5 block"><FieldName>Keywords</FieldName></label>
            <ChipInput
              id={keywordsId} placeholder="Add a keyword" invalid={!!errors.keywords} pending={pending} onPending={setPending}
              chips={form.keywords.map((c) => ({ text: c.text, icon: c.ai ? <Sparkles className="h-3 w-3 shrink-0" role="img" aria-label="Suggested by AI" /> : undefined }))}
              onAdd={(typed) => { const r = addKeywords(latest.current.keywords, typed); latest.current = { ...latest.current, keywords: r.chips }; set({ keywords: r.chips }, 'keywords'); return r.repeats; }}
              onRemove={(word) => set({ keywords: form.keywords.filter((c) => c.text !== word) }, 'keywords')}
            />
            {errors.keywords && <p role="alert" className="mt-1.5 text-[14px] font-medium text-red-600">{errors.keywords}</p>}
            <div className="mt-1.5 flex items-start justify-between gap-1.5 text-[12px] leading-4">
              <span className="min-w-0 text-site-ink/60">{hasAi && <><Sparkles className="mr-1 inline h-3 w-3 align-[-1px]" aria-hidden="true" />Suggested by AI · edit them as you like</>}</span>
              <button type="button" disabled={suggesting || !form.label.trim()} onClick={() => void suggest(false)}
                className="inline-flex shrink-0 items-center gap-1 rounded font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/40 disabled:text-site-ink/40 disabled:no-underline">
                {suggesting ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3 w-3" aria-hidden="true" />}
                {suggesting ? 'Suggesting…' : hasAi ? 'Suggest again' : 'Suggest with AI'}
              </button>
            </div>
            {aiOff && (
              <p className="mt-1.5 text-[13px] leading-4 text-site-ink/70">
                {NOT_SET_UP}{superAdmin && <> <Link href="/admin/settings/ai-providers" className="font-medium text-site-ink2 underline underline-offset-2">Go to Settings</Link></>}
              </p>
            )}
          </div>
        )}
        {form.conditionType === 'intent' && (
          <Field label={<FieldName>Topic</FieldName>}>
            {(id) => (
              <Select id={id} fieldSize="dense" className={INPUT} value={form.intent} onChange={(e) => set({ intent: e.target.value })}>
                <option value="">Choose a topic</option>
                {INTENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                {/* A saved value the list doesn't have stays selected, in plain words. */}
                {form.intent && !INTENTS.some(([v]) => v === form.intent) && <option value={form.intent}>{humanise(form.intent)}</option>}
              </Select>
            )}
          </Field>
        )}
        {form.conditionType === 'sentiment' && (
          <Field label={<FieldName>Mood</FieldName>}>
            {(id) => (
              <Select id={id} fieldSize="dense" className={INPUT} value={form.mood} onChange={(e) => set({ mood: e.target.value })}>
                <option value="">Choose a mood</option>
                {MOODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                {form.mood && !MOODS.some(([v]) => v === form.mood) && <option value={form.mood}>{humanise(form.mood)}</option>}
              </Select>
            )}
          </Field>
        )}
        {form.conditionType === 'lead_status' && (
          <fieldset>
            <legend className="mb-1"><FieldName>Stages</FieldName></legend>
            <StageChecks value={form.stages} onChange={(stages) => set({ stages })} />
            <p className="mt-1 text-[13px] text-site-ink/55">Only fires for leads at these stages.</p>
          </fieldset>
        )}

        <Field label={<FieldName>Then</FieldName>}>
          {(id) => (
            <span className="relative block">
              <ActionIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" />
              <Select id={id} fieldSize="dense" className={`${INPUT} !pl-9`} value={form.action} onChange={(e) => { set({ action: e.target.value as NodeAction }); setErrors((x) => ({ label: x.label, keywords: x.keywords })); }}>
                {ACTIONS.map((a) => <option key={a} value={a}>{ACTION_LABELS[a]}</option>)}
              </Select>
            </span>
          )}
        </Field>

        {form.action === 'reply' && messageField('Reply', 4, { placeholder: 'e.g. Hi {{lead_first_name}}, our weekend menu starts at…' })}
        {form.action === 'send_link' && (
          <>
            <Field label={<FieldName>Link</FieldName>} error={errors.link}>
              {(id, d) => <Input id={id} aria-describedby={d} data-field="link" type="url" inputMode="url" fieldSize="dense" className={INPUT} placeholder="https://" autoComplete="off" invalid={!!errors.link} value={form.link} onChange={(e) => set({ link: e.target.value }, 'link')} />}
            </Field>
            {messageField('Message with the link (optional)', 3)}
          </>
        )}
        {form.action === 'escalate_human' && messageField('Message before handover (optional)', 3, { hint: 'Sent right before a teammate takes over. Leave empty to hand over quietly.' })}
        {form.action === 'change_status' && (
          <>
            <Field label={<FieldName>Move to</FieldName>} error={errors.target}>
              {(id, d) => (
                <Select id={id} aria-describedby={d} data-field="target" fieldSize="dense" className={INPUT} invalid={!!errors.target} value={form.target} onChange={(e) => set({ target: e.target.value }, 'target')}>
                  <option value="">Choose a stage</option>
                  {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>)}
                </Select>
              )}
            </Field>
            {messageField('Message (optional)', 3, { hint: 'Leave empty to move them quietly.' })}
          </>
        )}
        {form.action === 'book_trial' && (
          <div className="space-y-1.5 rounded-[10px] bg-site-ink/[.04] px-3 py-2.5 text-[13px] leading-[18px] text-site-ink/70">
            <p>Uses your booking settings. The lead moves to Trial booked when they book.</p>
            {node?.action === 'book_trial' && node.replyTemplate?.trim() && <p>Its saved message is kept as it is: “{node.replyTemplate.trim()}”</p>}
          </div>
        )}
      </form>
    </PanelShell>
  );
}

/** The six lead stages as checkboxes (a step's condition, and who the tree responds to). */
export function StageChecks({ value, onChange, disabled }: { value: string[]; onChange: (next: string[]) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-x-3">
      {LEAD_STATUSES.map((s) => (
        <label key={s} className="flex h-8 cursor-pointer items-center gap-2 text-[14px] text-site-ink2">
          <input type="checkbox" disabled={disabled} checked={value.includes(s)} onChange={(e) => onChange(e.target.checked ? [...value, s] : value.filter((x) => x !== s))} className="h-4 w-4 cursor-pointer accent-site-ink2" />
          {LEAD_STATUS_LABELS[s]}
        </label>
      ))}
    </div>
  );
}
