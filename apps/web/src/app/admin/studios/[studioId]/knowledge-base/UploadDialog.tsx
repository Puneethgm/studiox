'use client';

// "Add files": pick or drop several files; each one is read on its own, one after another, and shows its own result. One bad file
// never discards the others. Images are read for text (OCR) and wait here for the owner to check that text before it is added.
// (Server Actions give no byte progress, so a file shows "Reading…" until its result comes back.)

import { AlertCircle, CircleCheck, FileImage, FileText, Loader2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { uploadDocument, uploadImage } from './kbActions';
import { ACCEPT, checkFile, friendlyError, hasName, isImage, type KBFile } from './logic';

type Status = 'queued' | 'reading' | 'added' | 'review' | 'failed' | 'duplicate' | 'skipped';
interface Row { id: number; file: File; status: Status; error?: string; text?: string; url?: string; replace?: boolean }

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function UploadDialog({ open, onClose, studioId, existing, onAdd }: {
  open: boolean; onClose: () => void; studioId: string;
  existing: { name: string }[];
  /** Add a document to the list; `replace` swaps the one with the same name instead of adding a second. */
  onAdd: (file: KBFile, replace: boolean) => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const rowsRef = useRef<Row[]>([]); // the source of truth: updated at once, so the work loop never reads a stale list
  const existingRef = useRef(existing);
  existingRef.current = existing;
  const working = useRef(false);

  const set = (next: Row[]) => { rowsRef.current = next; setRows(next); };
  const patch = (id: number, p: Partial<Row>) => set(rowsRef.current.map((r) => (r.id === id ? { ...r, ...p } : r)));
  useEffect(() => { if (open) { rowsRef.current = []; setRows([]); setDragging(false); } }, [open]);
  const busy = rows.some((r) => r.status === 'queued' || r.status === 'reading');
  const unresolved = rows.some((r) => r.status === 'review' || r.status === 'duplicate');

  // One file at a time: Server Actions from one page run in order anyway, and this way "Waiting" and "Reading" are honest.
  async function work() {
    if (working.current) return;
    working.current = true;
    try {
      for (;;) {
        const next = rowsRef.current.find((r) => r.status === 'queued');
        if (!next) break;
        patch(next.id, { status: 'reading' });
        const fd = new FormData();
        fd.append('file', next.file);
        let res;
        try { res = isImage(next.file.name) ? await uploadImage(studioId, fd) : await uploadDocument(studioId, fd); }
        catch (e) { res = { ok: false as const, error: friendlyError(e, 'Try again.') }; }
        if (!res.ok) { patch(next.id, { status: 'failed', error: res.error }); continue; }
        if (isImage(next.file.name)) {
          if (!res.text.trim()) patch(next.id, { status: 'failed', error: 'We couldn’t find any text in this image.' });
          else patch(next.id, { status: 'review', text: res.text, url: res.url });
        } else {
          onAdd({ name: res.name, url: res.url, text: res.text, platform: 'all' }, !!next.replace);
          patch(next.id, { status: 'added' });
        }
      }
    } finally { working.current = false; }
  }

  function pick(list: FileList | File[] | null | undefined) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const taken = [...existingRef.current, ...rowsRef.current.filter((r) => r.status === 'added' || r.status === 'review' || r.status === 'reading' || r.status === 'queued').map((r) => ({ name: r.file.name }))];
    const added: Row[] = files.map((file) => {
      const error = checkFile(file);
      const dup = !error && hasName(taken, file.name);
      if (!error) taken.push({ name: file.name });
      return { id: ++seq.current, file, status: error ? 'failed' : dup ? 'duplicate' : 'queued', error: error ?? undefined };
    });
    set([...rowsRef.current, ...added]);
    void work();
  }

  function decide(id: number, replace: boolean) {
    if (!replace) { patch(id, { status: 'skipped' }); return; }
    patch(id, { status: 'queued', replace: true });
    void work();
  }

  function confirmImage(r: Row) {
    onAdd({ name: r.file.name, url: r.url ?? '', text: r.text ?? '', platform: 'all' }, hasName(existingRef.current, r.file.name));
    patch(r.id, { status: 'added' });
  }

  async function close() {
    if (busy) { toast('Still reading your files…'); return; }
    if (unresolved && !(await confirmDialog({ title: 'Discard changes?', message: 'Files you haven’t finished won’t be added.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }

  const added = rows.filter((r) => r.status === 'added').length;

  return (
    <Dialog open={open} onClose={() => void close()} widthClassName="max-w-[560px]">
      <DialogHeader icon={<Upload />} title="Add files" onClose={() => void close()} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files); }}
          className={cn('flex flex-col items-center justify-center rounded-[16px] border-2 border-dashed px-4 text-center transition-colors', rows.length > 0 ? 'py-3' : 'py-6', dragging ? 'border-site-ink2 bg-site-ink/[.04]' : 'border-zinc-300')}
        >
          <input ref={input} type="file" multiple accept={ACCEPT} aria-label="Choose files" className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
          {rows.length === 0 && <Upload className="h-8 w-8 text-site-ink/50" aria-hidden="true" />}
          <span className={cn('text-[15px] text-site-ink2', rows.length === 0 && 'mt-2')}>Drag and drop files here, or</span>
          <Button variant="secondary" size="sm" className="mt-2" onClick={() => input.current?.click()}>Browse files</Button>
          {rows.length === 0 && <span className="mt-2 max-w-sm text-[13px] leading-5 text-site-ink/60">PDF, Word, PowerPoint, Excel, text, CSV, Markdown or JSON, up to 20 MB each. For an image (JPG, PNG or WebP) we read the text and you check it before it’s added.</span>}
        </div>

        {rows.length > 0 && (
          <ul className="divide-y divide-[var(--border-default)] rounded-[12px] border border-[var(--border-default)]">
            {rows.map((r) => (
              <li key={r.id} className="space-y-2 px-4 py-3">
                <div className="flex items-start gap-2.5">
                  {isImage(r.file.name) ? <FileImage className="mt-0.5 h-4 w-4 shrink-0 text-site-ink/60" aria-hidden="true" /> : <FileText className="mt-0.5 h-4 w-4 shrink-0 text-site-ink/60" aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2 text-[15px] leading-5 text-site-ink2"><span className="truncate font-medium">{r.file.name}</span><span className="shrink-0 text-[13px] text-site-ink/50">{size(r.file.size)}</span></p>
                    <div role="status" className="mt-1 text-[14px] leading-5">
                      {r.status === 'queued' && <span className="text-site-ink/60">Waiting…</span>}
                      {r.status === 'reading' && <span className="inline-flex items-center gap-1.5 text-site-ink/70"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Reading…</span>}
                      {r.status === 'added' && <span className="inline-flex items-center gap-1.5 text-site-ink2"><CircleCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />Added</span>}
                      {r.status === 'skipped' && <span className="text-site-ink/60">Skipped</span>}
                      {r.status === 'review' && <span className="text-site-ink/70">Check the text we read, then add it.</span>}
                      {r.status === 'failed' && <span className="flex items-start gap-1.5 text-red-600"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span><span className="font-medium">Couldn’t read this file.</span> {r.error}</span></span>}
                      {r.status === 'duplicate' && (
                        <div className="space-y-2">
                          <p className="text-site-ink2">{r.file.name} is already in the list. Replace it?</p>
                          <div className="flex gap-2"><Button size="sm" onClick={() => decide(r.id, true)}>Replace</Button><Button size="sm" variant="ghost" onClick={() => decide(r.id, false)}>Skip</Button></div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                {r.status === 'review' && (
                  <div className="space-y-2 pl-[26px]">
                    <Textarea aria-label={`Text read from ${r.file.name}`} rows={8} value={r.text ?? ''} onChange={(e) => patch(r.id, { text: e.target.value })} />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => patch(r.id, { status: 'skipped' })}>Discard</Button>
                      <Button size="sm" disabled={!(r.text ?? '').trim()} onClick={() => confirmImage(r)}>Add to knowledge base</Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-end gap-3 border-t border-site-ink/[0.07] px-6 py-4">
        {added > 0 && !busy && <span className="mr-auto text-[14px] text-site-ink/70">{added} {added === 1 ? 'file' : 'files'} added</span>}
        <Button onClick={() => void close()} disabled={busy}>Done</Button>
      </div>
    </Dialog>
  );
}
