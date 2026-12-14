'use client';

import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { FieldError } from '@/components/ui/Label';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { useUnsavedWarning } from '@/lib/useUnsavedWarning';
import { createExternalLeadsSheet, deleteExternalLeadsSheet, updateExternalLeadsSheet, type ExternalLeadsSheet, type ExternalLeadsSheetSettingsData } from '../../actions';
import { failureOf, NETWORK_ERROR, shortId, ToggleRow } from './shared';

type Values = ExternalLeadsSheetSettingsData;

const COLUMNS = [
  ['nameColumn', 'Full name'],
  ['firstNameColumn', 'First name'],
  ['lastNameColumn', 'Last name'],
  ['emailColumn', 'Email'],
  ['phoneColumn', 'Phone'],
  ['sourceColumn', 'Source'],
  ['notesColumn', 'Notes'],
  ['dateColumn', 'Date'],
  ['hotLeadColumn', 'Hot lead'],
  ['trialPurchasedColumn', 'Trial purchased'],
] as const satisfies readonly (readonly [keyof Values, string])[];

const FIELDS = ['spreadsheetId', 'tabName', 'active', 'autoContactEnabled', 'continueAiAfterGreeting', 'landingPageUrl', 'landingPageName', ...COLUMNS.map(([k]) => k)];

// Only what the API declares: it rejects unknown fields, and a fetched sheet also carries id, studioId and timestamps.
const toValues = (s: Values): Values => ({
  spreadsheetId: s.spreadsheetId ?? '', tabName: s.tabName ?? '', active: !!s.active, autoContactEnabled: !!s.autoContactEnabled, continueAiAfterGreeting: !!s.continueAiAfterGreeting,
  landingPageUrl: s.landingPageUrl ?? '', landingPageName: s.landingPageName ?? '',
  nameColumn: s.nameColumn ?? '', firstNameColumn: s.firstNameColumn ?? '', lastNameColumn: s.lastNameColumn ?? '', emailColumn: s.emailColumn ?? '', phoneColumn: s.phoneColumn ?? '',
  sourceColumn: s.sourceColumn ?? '', notesColumn: s.notesColumn ?? '', dateColumn: s.dateColumn ?? '', hotLeadColumn: s.hotLeadColumn ?? '', trialPurchasedColumn: s.trialPurchasedColumn ?? '',
});

type Result = { ok: true } | { ok: false; error: string };

export function ImportSheetsCard({ studioId, initial }: { studioId: string; initial: ExternalLeadsSheet[] }) {
  const [sheets, setSheets] = useState(initial);
  const [open, setOpen] = useState<string[]>(initial[0] ? [initial[0].id] : []); // the first sheet starts open
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  async function remove(sheet: ExternalLeadsSheet): Promise<Result> {
    try {
      const res = await deleteExternalLeadsSheet(studioId, sheet.id);
      if (!res.ok) return { ok: false, error: failureOf(res, []).error };
    } catch {
      return { ok: false, error: NETWORK_ERROR };
    }
    setSheets((l) => l.filter((x) => x.id !== sheet.id));
    toast('Sheet removed');
    return { ok: true };
  }

  return (
    <Card
      noPadding
      serifTitle
      title="Import leads from sheets"
      subtitle="Add as many sheets as you need. Each is checked on its own and its new rows become leads. Share each sheet with our service account as Viewer: we only read it, never write to it."
    >
      {sheets.length === 0 ? (
        <p className="px-5 py-5 text-[14px] text-[var(--text-secondary)] sm:px-6">No sheets to import from yet. Add one below.</p>
      ) : (
        <ul className="divide-y divide-[var(--border-default)]">
          {sheets.map((sheet) => {
            const isOpen = open.includes(sheet.id);
            return (
              <li key={sheet.id}>
                <h4>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`sheet-${sheet.id}`}
                    onClick={() => toggle(sheet.id)}
                    className="flex min-h-[52px] w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink2/25 sm:px-6 dark:hover:bg-white/5"
                  >
                    <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-[var(--text-primary)]">
                      {sheet.tabName || 'Sheet1'} · {shortId(sheet.spreadsheetId)}
                    </span>
                    {sheet.active ? <Badge tone="mint" size="md">Importing</Badge> : <Badge tone="neutral" size="md" className="bg-white">Paused</Badge>}
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform', isOpen && 'rotate-180')} aria-hidden="true" />
                  </button>
                </h4>
                {/* Kept mounted while closed, so edits that aren't saved yet survive a collapse. */}
                <div id={`sheet-${sheet.id}`} hidden={!isOpen} className="px-5 pb-5 pt-1 sm:px-6">
                  <SheetEditor
                    studioId={studioId}
                    sheet={sheet}
                    onSaved={(next) => setSheets((l) => l.map((x) => (x.id === next.id ? next : x)))}
                    onRemove={() => remove(sheet)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AddSheet
        studioId={studioId}
        onAdded={(sheet) => { setSheets((l) => [...l, sheet]); setOpen((o) => [...o, sheet.id]); }}
      />
    </Card>
  );
}

/** One sheet's settings as a small form: Save and Discard appear once something changed. */
function SheetEditor({ studioId, sheet, onSaved, onRemove }: {
  studioId: string;
  sheet: ExternalLeadsSheet;
  onSaved: (sheet: ExternalLeadsSheet) => void;
  onRemove: () => Promise<Result>;
}) {
  const [saved, setSaved] = useState(() => toValues(sheet));
  const [v, setV] = useState(saved);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  useUnsavedWarning(dirty);

  const found: Partial<Record<keyof Values, string>> = {};
  if (!v.spreadsheetId.trim()) found.spreadsheetId = 'Enter a spreadsheet ID or URL.';
  if (!v.tabName.trim()) found.tabName = 'Enter the tab name, for example Sheet1.';
  for (const [key] of COLUMNS) if (v[key] && !/^[A-Za-z]{1,3}$/.test(v[key])) found[key] = 'Use a column letter, like A or AB.';
  const showing = dirty || tried;
  const err = (k: keyof Values) => (showing ? found[k] ?? serverErrors[k] : undefined);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setV((p) => ({ ...p, [key]: value }));
    setServerErrors((e) => ({ ...e, [key]: '' }));
    setFormError(null);
  };
  const discard = () => { setV(saved); setServerErrors({}); setFormError(null); setTried(false); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(found).some(Boolean)) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const body: Values = { ...v, spreadsheetId: v.spreadsheetId.trim(), tabName: v.tabName.trim(), landingPageUrl: v.landingPageUrl.trim(), landingPageName: v.landingPageName.trim() };
    for (const [key] of COLUMNS) body[key] = v[key].toUpperCase();
    setSaving(true);
    setFormError(null);
    try {
      const res = await updateExternalLeadsSheet(studioId, sheet.id, body);
      if (!res.ok) {
        const f = failureOf(res, FIELDS);
        setServerErrors(f.fieldErrors);
        setFormError(f.error);
        return;
      }
      setSaved(body);
      setV(body);
      setTried(false);
      setServerErrors({});
      onSaved({ ...sheet, ...body, ...(res.sheet ?? {}) });
      toast('Sheet saved');
    } catch {
      setFormError(NETWORK_ERROR);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: 'Remove this sheet?',
      message: `This stops importing from “${sheet.tabName || 'Sheet1'} · ${shortId(sheet.spreadsheetId)}”. Leads already imported are kept.`,
      confirmLabel: 'Remove sheet',
      tone: 'danger',
      destructive: true,
    });
    if (!ok) return;
    setRemoving(true);
    const res = await onRemove();
    setRemoving(false); // a removed sheet unmounts this editor; a failed one stays and shows why
    if (!res.ok) setFormError(res.error);
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Spreadsheet ID or URL" error={err('spreadsheetId')}>
          {(id, d) => <Input id={id} aria-describedby={d} fieldSize="dense" autoComplete="off" value={v.spreadsheetId} invalid={!!err('spreadsheetId')} onChange={(e) => set('spreadsheetId', e.target.value)} />}
        </Field>
        <Field label="Tab name" error={err('tabName')}>
          {(id, d) => <Input id={id} aria-describedby={d} fieldSize="dense" autoComplete="off" placeholder="Sheet1" value={v.tabName} invalid={!!err('tabName')} onChange={(e) => set('tabName', e.target.value)} />}
        </Field>
        <Field label="Landing page name" error={err('landingPageName')}>
          {(id, d) => <Input id={id} aria-describedby={d} fieldSize="dense" autoComplete="off" placeholder="e.g. Partner signup form" value={v.landingPageName} invalid={!!err('landingPageName')} onChange={(e) => set('landingPageName', e.target.value)} />}
        </Field>
        <Field label="Landing page URL" error={err('landingPageUrl')}>
          {(id, d) => <Input id={id} aria-describedby={d} fieldSize="dense" autoComplete="off" placeholder="https://..." value={v.landingPageUrl} invalid={!!err('landingPageUrl')} onChange={(e) => set('landingPageUrl', e.target.value)} />}
        </Field>
      </div>
      <p className="mt-2 text-[14px] leading-snug text-[var(--text-secondary)]">
        Set a landing page name to show this sheet&rsquo;s leads as their own row in the KPI dashboard&rsquo;s “by landing page” breakdown. Leave it blank to skip that.
      </p>

      <div className="mt-2">
        <ToggleRow title="Import on" description="Check this sheet for new rows and turn them into leads." checked={v.active} onChange={(n) => set('active', n)} />
        <ToggleRow title="Auto-contact new leads" description="Start the WhatsApp outreach flow automatically for leads imported from this sheet." checked={v.autoContactEnabled} onChange={(n) => set('autoContactEnabled', n)} />
        <ToggleRow title="Continue AI after greeting" description="Let the AI keep replying after the first message, instead of handing over to your team." checked={v.continueAiAfterGreeting} onChange={(n) => set('continueAiAfterGreeting', n)} />
      </div>

      <h5 className="mb-3 mt-4 text-[15px] font-medium text-[var(--text-primary)]">Column mapping</h5>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {COLUMNS.map(([key, label]) => (
          <Field key={key} label={label} error={err(key)}>
            {(id, d) => (
              <Input
                id={id}
                aria-describedby={d}
                fieldSize="dense"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={3}
                placeholder="e.g. A"
                value={v[key]}
                invalid={!!err(key)}
                onChange={(e) => set(key, e.target.value.toUpperCase())}
              />
            )}
          </Field>
        ))}
      </div>
      <div className="mt-3 space-y-1 text-[14px] leading-snug text-[var(--text-secondary)]">
        <p>Use the full name column if your sheet has one combined name column instead of separate first and last name columns.</p>
        <p>Hot lead column values are HOT, WARM or COLD. Only WARM leads get auto-contacted.</p>
        <p>A Trial purchased column value of YES also skips auto-contact.</p>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-[var(--border-default)] pt-4">
        <Button type="button" variant="secondary" size="sm" loading={removing} disabled={saving} onClick={remove}>Remove sheet</Button>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {formError && <div role="alert"><FieldError message={formError} /></div>}
          {dirty && (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={saving}>Discard</Button>
              <Button type="submit" size="sm" loading={saving}>Save</Button>
            </>
          )}
        </div>
      </div>
    </form>
  );
}

/** Add a sheet: an ID and a tab. It starts paused, with the usual first name, last name, email and phone columns (A to D). */
function AddSheet({ studioId, onAdded }: { studioId: string; onAdded: (sheet: ExternalLeadsSheet) => void }) {
  const [id, setId] = useState('');
  const [tab, setTab] = useState('Sheet1');
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string>();
  const [adding, setAdding] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldError(undefined);
    if (!id.trim()) return setFieldError('Enter a spreadsheet ID or URL.');
    setAdding(true);
    try {
      const res = await createExternalLeadsSheet(studioId, {
        spreadsheetId: id.trim(), tabName: tab.trim() || 'Sheet1',
        nameColumn: '', firstNameColumn: 'A', lastNameColumn: 'B', emailColumn: 'C', phoneColumn: 'D',
        sourceColumn: '', notesColumn: '', dateColumn: '', hotLeadColumn: '', trialPurchasedColumn: '',
        landingPageUrl: '', landingPageName: '',
        continueAiAfterGreeting: true, autoContactEnabled: true, active: false,
      });
      if (!res.ok || !res.sheet) {
        const f = res.ok ? { error: 'Couldn’t add the sheet. Try again.', fieldErrors: {} as Record<string, string> } : failureOf(res, ['spreadsheetId']);
        setFieldError(f.fieldErrors.spreadsheetId);
        setError(f.error);
        return;
      }
      onAdded(res.sheet);
      setId('');
      setTab('Sheet1');
      toast('Sheet added. It starts paused.');
    } catch {
      setError(NETWORK_ERROR);
    } finally {
      setAdding(false);
    }
  }

  return (
    <form onSubmit={add} noValidate className="border-t border-[var(--border-default)] px-5 py-5 sm:px-6">
      <h4 className="text-[15px] font-medium text-[var(--text-primary)]">Add a sheet</h4>
      <p className="mb-3 mt-0.5 text-[14px] text-[var(--text-secondary)]">New sheets start paused. Turn import on once the columns are mapped.</p>
      <div className="grid items-start gap-3 sm:grid-cols-[1fr_200px_auto]">
        <Field label="Spreadsheet ID or URL" error={fieldError}>
          {(fid, d) => <Input id={fid} aria-describedby={d} fieldSize="dense" autoComplete="off" placeholder="Paste a Google Sheets link or ID" value={id} invalid={!!fieldError} onChange={(e) => { setId(e.target.value); setFieldError(undefined); }} />}
        </Field>
        <Field label="Tab name">
          {(fid) => <Input id={fid} fieldSize="dense" autoComplete="off" placeholder="Sheet1" value={tab} onChange={(e) => setTab(e.target.value)} />}
        </Field>
        {/* An invisible copy of a field label, so the button sits level with the inputs whatever the label's height. */}
        <div>
          <span aria-hidden="true" className="invisible mb-1.5 hidden text-[14px] font-medium sm:block">Add</span>
          <Button type="submit" size="md" loading={adding}>Add sheet</Button>
        </div>
      </div>
      {error && <div role="alert"><FieldError message={error} /></div>}
    </form>
  );
}
