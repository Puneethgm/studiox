'use client';

// Add steps from a spreadsheet. Nothing is replaced; rows the API can't use are listed with the reason.
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { downloadSheet, treeApi } from './treeCalls';

interface RowError { rowNum: number; label?: string; error: string }
interface Result { created: number; errors: RowError[] }

const FALLBACK = 'Couldn’t import the file. Try again.';
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const isSheet = (name: string) => /\.xlsx?$/i.test(name);

export function ImportDialog({ open, onClose, studioId, treeId, onImported }: { open: boolean; onClose: () => void; studioId: string; treeId: string; onImported: () => Promise<unknown> }) {
  const [file, setFile] = useState<File | null>(null);
  const [wrong, setWrong] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setFile(null); setWrong(false); setError(''); setResult(null); setBusy(false); setOver(false); } }, [open]);

  function choose(next: File | undefined) {
    if (!next) return;
    setError('');
    setResult(null);
    if (!isSheet(next.name)) { setFile(null); setWrong(true); return; }
    setWrong(false);
    setFile(next);
  }

  async function run() {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    const form = new FormData();
    form.append('file', file);
    try {
      const reply = await treeApi<Partial<Result> | undefined>(`/api/v1/studios/${studioId}/decision-trees/${treeId}/nodes/import`, { method: 'POST', form });
      const done = { created: reply?.created ?? 0, errors: reply?.errors ?? [] };
      setResult(done);
      if (done.created > 0) await onImported().catch(() => toast('Added, but the tree couldn’t be reloaded. Refresh the page to see it.', 'error'));
    } catch (e) {
      // The API's own words when it gave any; a bare status or a thrown fetch gets ours.
      const said = e instanceof ApiError && e.status < 500 && !/^(HTTP|API) /.test(e.message) ? e.message : '';
      setError(said || FALLBACK);
    } finally {
      setBusy(false);
    }
  }

  const template = () => void downloadSheet(`/api/v1/studios/${studioId}/decision-trees/import-template`, 'decision-tree-template.xlsx')
    .catch(() => toast('Couldn’t download the template. Try again.', 'error'));
  const close = () => { if (!busy) onClose(); };

  return (
    <Dialog open={open} onClose={close} widthClassName="max-w-[480px] max-sm:[&_h2]:whitespace-normal max-sm:[&_h2]:text-[20px]">
      <DialogHeader title="Import steps from Excel" onClose={close} />
      <div className="min-h-0 space-y-3 overflow-y-auto px-6 py-4">
        <p className="text-[14px] text-site-ink/70">Steps are added to this tree. Nothing is replaced.</p>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[14px] text-site-ink2">Need the format?</span>
          <Button variant="outline" size="sm" onClick={template} leftIcon={<Download className="h-4 w-4" />}>Download template</Button>
        </div>
        <input ref={picker} type="file" accept=".xlsx,.xls" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
        {file ? (
          <div className="flex items-center gap-3 rounded-[10px] border border-[var(--border-default)] bg-white px-3 py-2.5">
            <FileSpreadsheet className="h-5 w-5 shrink-0 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-site-ink2">{file.name}</span>
              <span className="block text-[13px] text-site-ink/60">{(file.size / 1024).toFixed(1)} KB</span>
            </span>
            <button type="button" disabled={busy} onClick={() => { setFile(null); setResult(null); setError(''); }} className="rounded text-[14px] font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/40 disabled:opacity-50">Remove</button>
          </div>
        ) : (
          <button
            type="button" onClick={() => picker.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); choose(e.dataTransfer.files?.[0]); }}
            className={cn('flex w-full flex-col items-center gap-2 rounded-[10px] border border-dashed px-4 py-7 text-center text-[14px] text-site-ink2 outline-none hover:bg-site-ink/[.02] focus-visible:ring-2 focus-visible:ring-site-ink/40', over ? 'border-site-ink2 bg-site-ink/[.03]' : 'border-site-ink/30')}
          >
            <Upload className="h-5 w-5 text-site-ink/60" strokeWidth={1.75} aria-hidden="true" />
            <span>Drop an .xlsx or .xls file, or <span className="font-medium underline underline-offset-2">browse</span></span>
          </button>
        )}
        {wrong && <p role="alert" className="text-[14px] font-medium text-red-600">Use an .xlsx or .xls file.</p>}
        {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
        {result && (
          <div role="status" className="space-y-2">
            <p className={cn('rounded-[10px] px-3 py-2 text-[14px] font-medium text-site-ink2', result.created > 0 ? 'bg-site-mint' : 'bg-site-butter')}>
              {result.created > 0 ? `${count(result.created, 'step')} added.` : 'No steps were added.'}
            </p>
            {result.errors.length > 0 && (
              <>
                <p className="text-[13px] text-site-ink/60">{count(result.errors.length, 'row')} skipped:</p>
                <ul className="max-h-40 overflow-y-auto rounded-[10px] border border-[var(--border-default)] bg-white">
                  {result.errors.map((r, i) => (
                    <li key={i} className="border-b border-site-ink/[0.07] px-3 py-2 text-[13px] leading-[18px] text-site-ink2 last:border-b-0">Row {r.rowNum}{r.label ? ` (${r.label})` : ''}: {r.error}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{result ? 'Close' : 'Cancel'}</Button>
        <Button disabled={!file || busy || !!result} onClick={() => void run()}>{busy ? 'Importing…' : 'Import'}</Button>
      </div>
    </Dialog>
  );
}
