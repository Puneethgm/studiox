'use client';

// Add CRM, as a right-hand sheet in three steps: name & docs → the AI reads it → review (the new draft is selected).

import { Check, FileText, UploadCloud, Wand2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { FieldError, Label } from '@/components/ui/Label';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { AiConfigForm } from './DocReadingAi';
import { useCrm } from './store';
import type { CrmProvider } from './types';
import { Sheet } from './ui-bits';

const MAX_DOCS = 1_500_000; // ~1.5 MB of text
const FILE_OK = /\.(json|ya?ml|txt|md)$/i;
const STEPS = ['Name & docs', 'AI reads it', 'Review'];
const LINES = ['Reading the doc', 'Finding endpoints', 'Drafting mappings'];
const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} KB`;

export function AddCrmSheet({ open, onClose, onDrafted }: { open: boolean; onClose: () => void; onDrafted: (provider: CrmProvider) => void }) {
  const { ai, api } = useCrm();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const reqId = useRef(0);
  const [step, setStep] = useState<1 | 2>(1);
  const [phase, setPhase] = useState(0);
  const [name, setName] = useState('');
  const [docs, setDocs] = useState('');
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [errors, setErrors] = useState<{ name?: string; docs?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  // Fresh sheet every time it opens (and any in-flight request from the last time is ignored).
  useEffect(() => {
    reqId.current++;
    setStep(1); setPhase(0); setName(''); setDocs(''); setFile(null); setErrors({}); setServerError(null); setDragging(false);
  }, [open]);

  // Honest visual pacing: the parse call has no progress events, so this timer only paces the display.
  // The last line stays "in progress" until the server actually answers.
  useEffect(() => {
    if (step !== 2) return;
    setPhase(0);
    const t = [setTimeout(() => setPhase(1), 2500), setTimeout(() => setPhase(2), 6000)];
    return () => t.forEach(clearTimeout);
  }, [step]);

  async function loadFile(f: File) {
    if (!FILE_OK.test(f.name)) { setErrors((e) => ({ ...e, docs: 'Use a .json, .yaml, .yml, .txt or .md file.' })); return; }
    if (f.size > MAX_DOCS) { setErrors((e) => ({ ...e, docs: 'That file is too large (the limit is about 1.5 MB). Try just the endpoints you need.' })); return; }
    setDocs(await f.text());
    setFile({ name: f.name, size: f.size });
    setErrors((e) => ({ ...e, docs: undefined }));
  }

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (!ai.configured) return;
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Give this CRM a name first.';
    if (!docs.trim()) next.docs = 'Paste or drop the API documentation first.';
    else if (docs.length > MAX_DOCS) next.docs = 'These docs are too large (the limit is about 1.5 MB). Paste just the endpoints you need.';
    setErrors(next);
    if (next.name || next.docs) return;

    setServerError(null);
    setStep(2);
    const mine = ++reqId.current;
    const r = await api.parse(name.trim(), docs).catch(() => null);
    // Cancelled while we waited: a Server Action can't be aborted, so the answer is simply ignored here.
    // The store still recorded the provider (the server really created the draft), so it shows up in the list.
    if (mine !== reqId.current) return;
    if (!r || !r.ok) {
      setServerError(r?.error ?? 'Could not reach the server. Check your connection and try again.');
      setStep(1);
      return;
    }
    toast(`${r.data.provider.name} drafted · review its operations`);
    onDrafted(r.data.provider);
    onClose();
  }

  async function requestClose() {
    if (step === 2) { reqId.current++; onClose(); return; }
    if ((name.trim() || docs.trim()) && !(await confirmDialog({ title: 'Discard this draft?', message: 'The docs you typed or dropped will be lost.', confirmLabel: 'Discard' }))) return;
    onClose();
  }

  const cancelReading = () => { reqId.current++; setStep(1); };
  const formId = `${id}-form`;

  return (
    <Sheet
      open={open}
      onClose={requestClose}
      title="Add a CRM"
      footer={step === 1 ? (
        <>
          <Button variant="secondary" onClick={requestClose}>Cancel</Button>
          <Button type="submit" form={formId} disabled={!ai.configured} leftIcon={<Wand2 className="h-4 w-4" />}>Read the docs</Button>
        </>
      ) : (
        <Button variant="secondary" onClick={cancelReading}>Cancel</Button>
      )}
    >
      <Stepper step={step} />

      {step === 2 ? (
        <div role="status" aria-live="polite" className="mt-6 rounded-[16px] border border-site-ink/[0.08] bg-white p-5">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-site-pulse motion-safe:animate-pulse" />
            <p className="text-[15px] font-medium text-site-ink2">Reading {name.trim() || 'the docs'}</p>
          </div>
          <ol className="mt-4 space-y-3">
            {LINES.map((l, i) => (
              <li key={l} className={cn('flex items-center gap-3 text-[15px]', i > phase ? 'text-site-ink/40' : 'text-site-ink2')}>
                {i < phase
                  ? <span className="grid h-5 w-5 place-items-center rounded-full bg-site-mint"><Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" /></span>
                  : <span aria-hidden="true" className={cn('h-5 w-5 rounded-full ring-1 ring-inset', i === phase ? 'ring-site-ink2 bg-site-ink/[.06] motion-safe:animate-pulse' : 'ring-site-ink/20')} />}
                {l}
                <span className="sr-only">{i < phase ? ' (done)' : i === phase ? ' (in progress)' : ''}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-[13px] leading-4 text-site-ink/55">This can take up to a minute for long docs. You can keep working in another tab.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {!ai.configured && (
            <div className="rounded-[12px] border border-site-ink/10 bg-site-ink/[.03] p-4">
              <p className="text-[15px] font-medium text-site-ink2">Set up the doc-reading AI first</p>
              <p className="mb-3.5 mt-0.5 text-[14px] leading-5 text-site-ink/60">Pick the model that reads CRM docs. You only do this once.</p>
              <AiConfigForm submitLabel="Save and continue" />
            </div>
          )}

          <form id={formId} onSubmit={start} noValidate>
            <fieldset disabled={!ai.configured} className="m-0 min-w-0 space-y-5 border-0 p-0 disabled:opacity-60">
              <div>
                <Label htmlFor={`${id}-name`}>CRM name</Label>
                <Input id={`${id}-name`} autoFocus={ai.configured} value={name} invalid={!!errors.name} placeholder="e.g. Mindbody"
                  onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: undefined })); }} />
                <FieldError message={errors.name} />
              </div>

              <div>
                <span id={`${id}-docs-label`} className="mb-1.5 block text-[14px] font-medium text-slate-700">API documentation</span>
                {file ? (
                  <div className="flex items-center gap-3 rounded-[12px] border border-site-ink/10 bg-white px-3.5 py-3">
                    <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-site-ink2">{file.name}</span>
                    <span className="shrink-0 text-[13px] text-site-ink/55">{kb(file.size)}</span>
                    <button type="button" aria-label={`Remove ${file.name}`} onClick={() => { setFile(null); setDocs(''); }}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-site-ink/60 hover:bg-site-ink/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/25">
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div
                    role="button" tabIndex={ai.configured ? 0 : -1} aria-disabled={!ai.configured} aria-labelledby={`${id}-docs-label`}
                    onClick={() => ai.configured && fileInput.current?.click()}
                    onKeyDown={(e) => { if (ai.configured && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fileInput.current?.click(); } }}
                    onDragOver={(e) => { e.preventDefault(); if (ai.configured) setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f && ai.configured) void loadFile(f); }}
                    className={cn(
                      'flex cursor-pointer flex-col items-center gap-1 rounded-[12px] border border-dashed px-4 py-6 text-center transition-colors focus-visible:border-site-ink2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-site-ink2/[.06]',
                      dragging ? 'border-site-ink2 bg-site-ink/5' : 'border-site-ink/25 hover:border-site-ink/45',
                    )}
                  >
                    <UploadCloud className="h-6 w-6 text-site-ink/50" aria-hidden="true" />
                    <span className="text-[15px] font-medium text-site-ink2">Drop a Swagger / OpenAPI / doc file here</span>
                    <span className="text-[13px] text-site-ink/55">or click to browse · .json, .yaml, .yml, .txt, .md</span>
                  </div>
                )}
                <input ref={fileInput} type="file" accept=".json,.yaml,.yml,.txt,.md" tabIndex={-1} className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadFile(f); }} />
              </div>

              <div>
                <Label htmlFor={`${id}-docs`}>Or paste the docs</Label>
                <Textarea id={`${id}-docs`} rows={8} value={docs} invalid={!!errors.docs} className="font-mono text-[13px]"
                  placeholder="Paste the CRM's API documentation here (Swagger/OpenAPI JSON or YAML, or free-form docs)..."
                  onChange={(e) => { setDocs(e.target.value); setFile(null); setErrors((x) => ({ ...x, docs: undefined })); }} />
                <FieldError message={errors.docs} />
              </div>
            </fieldset>
          </form>

          {serverError && <p role="alert" className="rounded-[12px] bg-red-50 px-3.5 py-3 text-[14px] font-medium leading-5 text-red-700 ring-1 ring-red-200">{serverError}</p>}
        </div>
      )}
    </Sheet>
  );
}

function Stepper({ step }: { step: 1 | 2 }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] sm:text-[14px]">
      {STEPS.map((label, i) => {
        const done = i < step - 1;
        const current = i === step - 1;
        return (
          <li key={label} aria-current={current ? 'step' : undefined} className={cn('flex items-center gap-1.5', current ? 'font-medium text-site-ink2' : done ? 'text-site-ink2' : 'text-site-ink/50')}>
            <span className={cn('grid h-5 w-5 place-items-center rounded-full text-[12px] font-medium', current ? 'bg-site-ink2 text-white' : done ? 'bg-site-mint text-site-ink2' : 'ring-1 ring-inset ring-site-ink/20')}>
              {done ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" /> : i + 1}
            </span>
            {label}
            {i < STEPS.length - 1 && <span aria-hidden="true" className="ml-1 h-px w-4 bg-site-ink/15 max-sm:hidden" />}
          </li>
        );
      })}
    </ol>
  );
}
