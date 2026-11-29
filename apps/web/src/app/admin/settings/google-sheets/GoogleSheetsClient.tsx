'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, UploadCloud } from 'lucide-react';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field, TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import { FieldError } from '@/components/ui/Label';
import { toast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { SectionHeader } from '../SectionHeader';
import { BrandLogo } from '@/components/site/BrandLogo';

export interface CredsStatus { configured?: boolean; clientEmail?: string; projectId?: string; error?: string }

const NOT_JSON = 'Please upload a valid JSON credentials file.';

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast('Copied');
  } catch {
    toast("Couldn't copy. Select the text and copy it instead.", 'error');
  }
}

function ReadOnlyRow({ label, value }: { label: string; value?: string }) {
  return (
    <Field label={label}>
      {(id) => (
        <TextField
          id={id}
          readOnly
          fieldSize="dense"
          className="font-mono"
          value={value || '—'}
          suffix={<IconButton label={`Copy ${label.toLowerCase()}`} disabled={!value} onClick={() => value && copy(value)}><Copy /></IconButton>}
        />
      )}
    </Field>
  );
}

export function GoogleSheetsClient({ initial }: { initial: CredsStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const configured = !!status.configured;
  const [open, setOpen] = useState(!configured);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const zone = useRef<HTMLButtonElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  function toggleOpen() {
    setOpen(!open);
    setError(undefined);
    if (!open) requestAnimationFrame(() => zone.current?.focus());
  }

  async function take(file: File | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) return setError(NOT_JSON);
    setError(undefined);
    if (configured) {
      const ok = await confirmDialog({
        title: 'Replace the Google credentials?',
        message: 'Lead sync switches to the new key once it’s verified.',
        confirmLabel: 'Replace credentials',
      });
      if (!ok) return;
    }
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      // api() adds the X-CSRF-Token header to every POST and leaves the multipart Content-Type to the browser, and it
      // is the call that works in demo mode. Its option type omits `body` although it forwards it, hence the cast.
      setStatus(await api<CredsStatus>('/api/v1/admin/google-credentials', { method: 'POST', body } as RequestInit));
      toast('Credentials verified and saved');
      setOpen(false);
      router.refresh(); // the settings rail's "Connected"
      requestAnimationFrame(() => toggle.current?.focus());
    } catch (e) {
      setError(e instanceof ApiError ? (e.message === `HTTP ${e.status}` ? `Upload failed (HTTP ${e.status})` : e.message) : 'Upload failed. Check your connection and try again.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <SectionHeader title="Google Sheets sync">New leads are copied into your master Google Sheet automatically.</SectionHeader>

      <div className="space-y-4">
        <Card
          serifTitle
          title={<span className="flex items-center gap-2.5"><BrandLogo name="Google Sheets" size={24} />Google Sheets</span>}
          action={<Badge tone={configured ? 'success' : 'neutral'} size="md">{configured ? 'Connected' : 'Not connected'}</Badge>}
          footer={
            <Button ref={toggle} variant="secondary" aria-expanded={open} aria-controls="replace-credentials" onClick={toggleOpen}>
              {configured ? 'Replace credentials' : 'Add credentials'}
            </Button>
          }
        >
          {configured ? (
            <div className="space-y-4">
              <ReadOnlyRow label="Service account" value={status.clientEmail} />
              <ReadOnlyRow label="Project" value={status.projectId} />
            </div>
          ) : (
            <p className="text-[14px] text-[var(--text-secondary)]">No service account connected yet. Add credentials to start copying new leads.</p>
          )}
          {status.error && (
            <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[14px] text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
              {status.error}
            </div>
          )}
        </Card>

        {open && (
          <Card
            id="replace-credentials"
            serifTitle
            title={configured ? 'Replace credentials' : 'Add credentials'}
            subtitle="Upload a Google Cloud service-account JSON key with Sheets access."
          >
            <button
              ref={zone}
              type="button"
              disabled={uploading}
              onClick={() => picker.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); take(e.dataTransfer.files[0]); }}
              className={cn(
                'flex w-full flex-col items-center gap-3 rounded-[16px] border-[1.5px] border-dashed bg-[var(--bg-page)] px-6 py-8 text-center transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25 disabled:cursor-wait disabled:opacity-60',
                dragging ? 'border-site-ink2 bg-site-sky/40' : error ? 'border-red-400' : 'border-zinc-300 hover:border-zinc-400 dark:border-zinc-600',
              )}
            >
              <SiteIcon icon={UploadCloud} className="h-8 w-8 dark:text-zinc-100" />
              <span className="text-[15px] font-medium text-[var(--text-primary)]">Drop google-credentials.json here</span>
              {/* Looks like a Button but isn't one: a button inside the drop-zone button would be invalid. */}
              <span className={buttonClass('secondary', 'md')}>{uploading ? 'Uploading…' : 'Choose file'}</span>
              <span className="text-[13px] text-[var(--text-secondary)]">.json only</span>
            </button>
            <input ref={picker} type="file" accept=".json" className="hidden" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
            <div role="alert"><FieldError message={error} /></div>
          </Card>
        )}
      </div>
    </>
  );
}
