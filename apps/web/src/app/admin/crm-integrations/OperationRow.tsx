'use client';

import * as Collapsible from '@radix-ui/react-collapsible';
import { Check, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { fromRows, isFlat, opState, parseMapping, toRows, type OpState } from './crm-data';
import { useCrm } from './store';
import { STATE_LABEL } from './ui-bits';
import type { CrmOperation, OperationKey } from './types';

type Spec = { key: OperationKey; label: string; description: string };
type MapRow = { key: string; path: string; isNew?: boolean };

export function OperationRow({ providerId, spec, operation }: { providerId: string; spec: Spec; operation?: CrmOperation }) {
  const [open, setOpen] = useState(false);
  const state = opState(operation);
  const route = operation ? `${operation.httpMethod} ${operation.pathTemplate}` : null;

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} className="border-t border-site-ink/[0.07] first:border-t-0">
      <Collapsible.Trigger asChild>
        <button
          type="button"
          className={cn(
            'group grid min-h-[44px] w-full items-center gap-x-3 px-1 py-1.5 text-left transition-colors hover:bg-site-ink/[0.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink/25',
            SPLIT,
          )}
        >
          <StateIcon state={state} />
          <span className="min-w-0">
            <span className="block text-[15px] font-medium leading-[18px] text-site-ink2 sm:truncate">{spec.label}</span>
            <span className="block text-[13px] leading-4 text-site-ink/60 sm:truncate">{spec.description}</span>
            {route && <span className={cn('mt-0.5 block truncate font-mono text-[12px] leading-4 text-site-ink/60', SHOW_PATH_UNDER)}>{route}</span>}
          </span>
          <span className={cn('min-w-0 border-l border-site-ink/[0.07] pl-4 font-mono text-[13px] text-site-ink/70', SHOW_PATH_COL)}>
            <span className="block truncate">{route ?? '—'}</span>
          </span>
          <span className="flex items-center justify-end gap-2">
            <span className={cn('inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium leading-none text-site-ink2', PILL[state])}>{STATE_LABEL[state]}</span>
            {state === 'missing' && !open && <span className="inline-flex max-sm:hidden h-7 items-center whitespace-nowrap rounded-full bg-white px-3 text-[13px] font-medium text-site-ink2 shadow-[0_0_0_1px_rgba(3,3,2,.12)] group-hover:shadow-[0_0_0_1px_rgba(3,3,2,.3)]">Map it</span>}
          </span>
          <ChevronRight className={cn('h-4 w-4 text-site-ink/50 transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-90')} aria-hidden="true" />
        </button>
      </Collapsible.Trigger>
      <Collapsible.Content>
        {/* Re-seeded from the saved operation after every save. */}
        <Editor key={operation?.updatedAt ?? 'new'} providerId={providerId} spec={spec} operation={operation} onDone={() => setOpen(false)} />
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

// The path gets its own column (the same width in every row) when the card is wide enough: tablets and 1024–1279px
// (one column), and from 1480px (two columns). In between the path sits under the label.
const SPLIT = 'grid-cols-[22px_minmax(0,1fr)_auto_20px] md:max-xl:grid-cols-[22px_minmax(0,1fr)_minmax(0,1fr)_156px_20px] min-[1480px]:grid-cols-[22px_minmax(0,1fr)_minmax(0,1fr)_156px_20px]';
const SHOW_PATH_COL = 'hidden md:max-xl:block min-[1480px]:block';
const SHOW_PATH_UNDER = 'md:max-xl:hidden min-[1480px]:hidden';

const PILL: Record<OpState, string> = { reviewed: 'bg-site-mint', review: 'bg-site-butter', missing: 'bg-site-ink/[.06]' };

function StateIcon({ state }: { state: OpState }) {
  if (state === 'reviewed') return <span aria-hidden="true" className="grid h-[18px] w-[18px] place-items-center rounded-full bg-site-green ring-1 ring-black/10"><Check className="h-3 w-3 text-site-ink2" strokeWidth={3} /></span>;
  if (state === 'review') return <span aria-hidden="true" className="h-[18px] w-[18px] rounded-full bg-site-yellow ring-1 ring-black/10" />;
  return <span aria-hidden="true" className="h-[18px] w-[18px] rounded-full ring-1 ring-inset ring-site-ink/30" />;
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function Editor({ providerId, spec, operation, onDone }: { providerId: string; spec: Spec; operation?: CrmOperation; onDone: () => void }) {
  const { api } = useCrm();
  const uid = useId();
  const [method, setMethod] = useState(operation?.httpMethod ?? 'GET');
  const [path, setPath] = useState(operation?.pathTemplate ?? '');
  const [req, setReq] = useState(() => init(operation?.requestMapping));
  const [resp, setResp] = useState(() => init(operation?.responseMapping));
  // A nested mapping can't be a flat table, so it opens as JSON.
  const [json, setJson] = useState(() => !req.flat || !resp.flat);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggleJson() {
    setError(null);
    if (!json) {
      setReq((m) => ({ ...m, text: JSON.stringify(fromRows(m.rows), null, 2) }));
      setResp((m) => ({ ...m, text: JSON.stringify(fromRows(m.rows), null, 2) }));
      return setJson(true);
    }
    const [a, b] = [parseMapping(req.text), parseMapping(resp.text)];
    if (!a || !b) return setError('Fix the JSON first: it has to be a valid object.');
    if (!isFlat(a) || !isFlat(b)) return setError('This mapping is nested, so it can only be edited as JSON.');
    setReq({ rows: toRows(a), text: req.text, flat: true });
    setResp({ rows: toRows(b), text: resp.text, flat: true });
    setJson(false);
  }

  async function save() {
    setError(null);
    const requestMapping = json ? parseMapping(req.text) : fromRows(req.rows);
    const responseMapping = json ? parseMapping(resp.text) : fromRows(resp.rows);
    if (!requestMapping || !responseMapping) return setError('Request and response mappings must be valid JSON objects.');
    if (!path.trim()) return setError('Path is required, e.g. /v2/members/{id}');
    setBusy(true);
    const r = await api.saveOperation(providerId, { operationKey: spec.key, httpMethod: method, pathTemplate: path.trim(), requestMapping, responseMapping, reviewed: true });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast(`${spec.label} marked as reviewed`);
    onDone();
  }

  return (
    <div className="mb-2 space-y-4 rounded-[14px] bg-site-ink/[0.03] p-4">
      <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-3">
        <div>
          <Label htmlFor={`${uid}-m`}>Method</Label>
          <Select id={`${uid}-m`} value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</Select>
        </div>
        <div>
          <Label htmlFor={`${uid}-p`}>Path</Label>
          <Input id={`${uid}-p`} className="font-mono text-[14px]" value={path} placeholder="/v2/members/{userId}" onChange={(e) => setPath(e.target.value)} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <MappingEditor title="What we send" hint="Our field → where it goes in the CRM’s request" m={req} onChange={setReq} json={json} uid={`${uid}-req`} />
        <MappingEditor title="What we read back" hint="Our field → where it lives in the CRM’s answer" m={resp} onChange={setResp} json={json} uid={`${uid}-resp`} />
      </div>

      {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" loading={busy} onClick={save} leftIcon={<Check className="h-3.5 w-3.5" />}>Save &amp; mark reviewed</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDone}>Cancel</Button>
        <button type="button" onClick={toggleJson} className="ml-auto rounded text-[13px] font-medium text-site-ink/70 underline underline-offset-2 hover:text-site-ink2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/25">
          {json ? 'Edit as a table' : 'Edit as JSON'}
        </button>
      </div>
    </div>
  );
}

interface MapState { rows: MapRow[]; text: string; flat: boolean }
const init = (m?: Record<string, unknown>): MapState => ({ rows: toRows(m ?? {}), text: JSON.stringify(m ?? {}, null, 2), flat: isFlat(m ?? {}) });

function MappingEditor({ title, hint, m, onChange, json, uid }: { title: string; hint: string; m: MapState; onChange: (m: MapState) => void; json: boolean; uid: string }) {
  const patch = (i: number, p: Partial<MapRow>) => onChange({ ...m, rows: m.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  return (
    <div className="min-w-0">
      <p id={`${uid}-t`} className="text-[14px] font-medium text-site-ink2">{title}</p>
      <p className="mb-2 text-[13px] leading-4 text-site-ink/55">{hint}</p>
      {json ? (
        <Textarea aria-labelledby={`${uid}-t`} rows={6} spellCheck={false} className="font-mono text-[13px]" value={m.text} onChange={(e) => onChange({ ...m, text: e.target.value })} />
      ) : (
        <div role="group" aria-labelledby={`${uid}-t`}>
          {m.rows.length > 0 && (
            <div className="mb-1 grid grid-cols-[minmax(0,.8fr)_minmax(0,1.4fr)_32px] gap-2 px-0.5 text-[12px] text-site-ink/55">
              <span>Our field</span><span>Where it lives in the CRM</span><span />
            </div>
          )}
          <div className="space-y-1.5">
            {m.rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,.8fr)_minmax(0,1.4fr)_32px] items-center gap-2">
                {r.isNew
                  ? <Input aria-label={`${title}: field name ${i + 1}`} fieldSize="sm" className="font-mono text-[13px]" placeholder="field" value={r.key} onChange={(e) => patch(i, { key: e.target.value })} />
                  : <span className="inline-flex h-8 min-w-0 items-center self-center"><span className="truncate rounded-full bg-site-sand px-2.5 py-1 font-mono text-[13px] leading-4 text-site-ink2">{r.key}</span></span>}
                <Input aria-label={`${title}: where ${r.key || 'this field'} lives`} fieldSize="sm" className="font-mono text-[13px]" placeholder="$.data.id" value={r.path} onChange={(e) => patch(i, { path: e.target.value })} />
                <IconButton tone="danger" label={`Remove ${r.key || 'field'}`} onClick={() => onChange({ ...m, rows: m.rows.filter((_, j) => j !== i) })}><Trash2 /></IconButton>
              </div>
            ))}
          </div>
          <Button size="sm" variant="outline" className="mt-2" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => onChange({ ...m, rows: [...m.rows, { key: '', path: '', isNew: true }] })}>Add field</Button>
        </div>
      )}
    </div>
  );
}
