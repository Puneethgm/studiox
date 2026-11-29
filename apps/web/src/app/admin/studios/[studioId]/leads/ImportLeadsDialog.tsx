'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, FileText, Upload } from 'lucide-react';
import { Button, buttonClass } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import type { Campaign } from '@/lib/types';
import { importLeadsAction } from './actions';

const WRONG_TYPE = 'Use a CSV or Excel file.';
const okType = (f: File) => /\.(csv|xlsx|xls)$/i.test(f.name);

/**
 * Import leads from a CSV or Excel file: download the template, choose which active campaign they join by default, drop the
 * file. Self-contained (it refreshes the page itself), so the Leads page and Birthdays both open it from their own state.
 * The server's message comes back as a toast; if the API lists problem rows they are shown here until "Done".
 */
export function ImportLeadsDialog({ open, onClose, studioId, campaigns, hint, campaignsForbidden }: {
  open: boolean; onClose: () => void; studioId: string; campaigns: Campaign[]; hint?: ReactNode; campaignsForbidden?: boolean;
}) {
  const router = useRouter();
  const active = campaigns.filter((c) => c.active !== false);
  const [campaignId, setCampaignId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rowErrors, setRowErrors] = useState<string[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Each time it opens: no file, the first active campaign chosen. (Only on open: a background refresh must not reset it.)
  useEffect(() => {
    if (!open) return;
    setFile(null); setFileError(''); setError(''); setRowErrors(null); setDragging(false);
    setCampaignId(active[0]?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function close() {
    if (loading) return;
    if (file && !rowErrors && !(await confirmDialog({ title: 'Discard changes?', message: 'The file you chose won’t be imported.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }

  function pick(f: File | undefined) {
    if (!f) return;
    if (!okType(f)) { setFile(null); setFileError(WRONG_TYPE); return; }
    setFile(f); setFileError(''); setError('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || (!campaignId && !campaignsForbidden)) return;
    setLoading(true);
    setError('');
    const fd = new FormData();
    fd.append('file', file);
    if (campaignId) fd.append('campaignId', campaignId);
    try {
      const res = await importLeadsAction(studioId, fd);
      if (!res.ok) { setError(res.error || 'Couldn’t import the leads.'); toast(res.error || 'Couldn’t import the leads.', 'error'); return; }
      toast(res.message || 'Leads imported.');
      router.refresh();
      if (res.rowErrors?.length) setRowErrors(res.rowErrors); else onClose();
    } catch {
      setError('Couldn’t import the leads. Try again.');
      toast('Couldn’t import the leads. Try again.', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => void close()} widthClassName="max-w-[520px]">
      <DialogHeader icon={<Upload />} title="Import leads" onClose={() => void close()} />
      {rowErrors ? (
        <>
          <div className="space-y-2 overflow-y-auto px-6 py-5 text-[15px] text-site-ink2">
            <p className="flex items-center gap-2 font-medium"><CircleCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" /> The import finished.</p>
            <p className="text-[14px]">{rowErrors.length} {rowErrors.length === 1 ? 'row' : 'rows'} couldn’t be imported:</p>
            <ul className="max-h-56 list-disc space-y-1 overflow-y-auto pl-5 text-[14px] leading-5 text-site-ink/70">{rowErrors.map((r, i) => <li key={i}>{r}</li>)}</ul>
          </div>
          <div className="flex shrink-0 justify-end border-t border-site-ink/[0.07] px-6 py-4"><Button onClick={onClose}>Done</Button></div>
        </>
      ) : (
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {hint && <p className="text-[14px] leading-5 text-site-ink/70">{hint}</p>}
            <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border-default)] bg-site-ink/[.03] p-3.5">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-site-ink2">Start from the template</p>
                <p className="text-[13px] leading-5 text-site-ink/60">Fill it in, then upload it below.</p>
              </div>
              <a href="/lead_import_template.csv" download="lead_import_template.csv" className={buttonClass('secondary', 'sm', 'shrink-0')}>Download template</a>
            </div>

            <Field label="Default campaign" hint={campaignsForbidden ? 'You don’t have access to campaigns, so leads will be added without one.' : active.length === 0 ? 'No active campaigns. Create one first, then import.' : 'Leads join this campaign unless the file says otherwise. Only active campaigns are listed.'}>
              {(id, d) => (
                <Select id={id} aria-describedby={d} className="text-[15px]" value={campaignId} disabled={active.length === 0} onChange={(e) => setCampaignId(e.target.value)}>
                  {active.length === 0 ? <option value="">{campaignsForbidden ? 'No campaign' : 'No active campaigns'}</option> : active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              )}
            </Field>

            <div>
              <p id="import-file-label" className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">File</p>
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
                className={cn('flex flex-col items-center justify-center rounded-[16px] border-2 border-dashed px-4 py-7 text-center transition-colors',
                  dragging ? 'border-site-ink2 bg-site-ink/[.04]' : file ? 'border-emerald-700/40 bg-site-mint/40' : fileError ? 'border-red-500' : 'border-zinc-300')}
              >
                <input ref={input} type="file" accept=".csv,.xlsx,.xls" aria-labelledby="import-file-label" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
                {file ? (
                  <>
                    <FileText className="h-8 w-8 text-emerald-700" aria-hidden="true" />
                    <span className="mt-2 max-w-full truncate text-[15px] font-medium text-site-ink2">{file.name}</span>
                    <span className="text-[13px] text-site-ink/60">{(file.size / 1024).toFixed(1)} KB</span>
                    <Button variant="ghost" size="sm" className="mt-2" onClick={() => setFile(null)}>Remove file</Button>
                  </>
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-site-ink/50" aria-hidden="true" />
                    <span className="mt-2 text-[15px] text-site-ink2">Drag and drop your file here, or</span>
                    <Button variant="secondary" size="sm" className="mt-2" onClick={() => input.current?.click()}>Browse files</Button>
                    <span className="mt-2 text-[13px] text-site-ink/60">CSV, XLSX or XLS</span>
                  </>
                )}
              </div>
              {fileError && <p role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">{fileError}</p>}
            </div>

            {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
          </div>
          <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
            <Button variant="ghost" disabled={loading} onClick={() => void close()}>Cancel</Button>
            <Button type="submit" loading={loading} disabled={!file || (!campaignId && !campaignsForbidden)}>Import leads</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
