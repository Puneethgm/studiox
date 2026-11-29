'use client';

// The editor's small dialogs. Each stays open while it saves and shows its own failure.
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ApiError } from '@/lib/api';
import type { TreeNode } from '@/lib/types';
import { StageChecks } from './NodePanel';
import { FieldName } from './PanelShell';

// On a phone a long title wraps instead of being cut.
const WIDTH = 'max-w-[440px] max-sm:[&_h2]:whitespace-normal max-sm:[&_h2]:text-[20px]';
const Footer = ({ children }: { children: React.ReactNode }) => <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">{children}</div>;

export function RespondsToDialog({ open, current, onClose, onSave }: { open: boolean; current: string[]; onClose: () => void; /** Throws when it fails. */ onSave: (statuses: string[]) => Promise<void> }) {
  const [picked, setPicked] = useState<string[]>(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the saved choice is read when it opens; a refresh mustn't undo ticks
  useEffect(() => { if (open) { setPicked(current); setSaving(false); setError(''); } }, [open]);
  async function save() {
    setSaving(true);
    setError('');
    try { await onSave(picked); onClose(); } catch { setError('Couldn’t save. Try again.'); setSaving(false); }
  }
  const close = () => { if (!saving) onClose(); };
  return (
    <Dialog open={open} onClose={close} widthClassName={WIDTH}>
      <DialogHeader title="Who should this tree respond to?" onClose={close} />
      <div className="px-6 py-4">
        <StageChecks value={picked} onChange={setPicked} disabled={saving} />
        <p className="mt-2 text-[13px] text-site-ink/60">Leave all empty to respond to every lead.</p>
        {error && <p role="alert" className="mt-2 text-[14px] font-medium text-red-600">{error}</p>}
      </div>
      <Footer>
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</Button>
      </Footer>
    </Dialog>
  );
}

export function RenameDialog({ open, current, onClose, onSave }: { open: boolean; current: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(current);
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read when it opens
  useEffect(() => { if (open) { setName(current); setSaving(false); setFieldError(''); setError(''); } }, [open]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setFieldError('Enter a name'); return; }
    setSaving(true);
    setError('');
    try { await onSave(name.trim()); onClose(); } catch (err) {
      const said = err instanceof ApiError ? err.details?.name : undefined;
      if (said) setFieldError(said); else setError('Couldn’t save. Try again.');
      setSaving(false);
    }
  }
  const close = () => { if (!saving) onClose(); };
  return (
    <Dialog open={open} onClose={close} widthClassName={WIDTH}>
      <DialogHeader title="Rename tree" onClose={close} />
      <form noValidate onSubmit={save}>
        <div className="px-6 py-4">
          <Field label={<FieldName>Name</FieldName>} error={fieldError}>
            {(id, d) => <Input id={id} aria-describedby={d} autoFocus required fieldSize="dense" className="text-[14px]" autoComplete="off" invalid={!!fieldError} value={name} onChange={(e) => { setName(e.target.value); setFieldError(''); }} />}
          </Field>
          {error && <p role="alert" className="mt-2 text-[14px] font-medium text-red-600">{error}</p>}
        </div>
        <Footer>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </Footer>
      </form>
    </Dialog>
  );
}

export function MoveUnderDialog({ step, targets, onClose, onMove }: {
  /** The step being moved; null closes the dialog. */
  step: TreeNode | null; targets: TreeNode[]; onClose: () => void; onMove: (parentId: string) => Promise<void>;
}) {
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setTo(''); setBusy(false); }, [step?.id]);
  const close = () => { if (!busy) onClose(); };
  async function move(e: React.FormEvent) {
    e.preventDefault();
    if (!to) return;
    setBusy(true);
    await onMove(to);
    onClose();
  }
  return (
    <Dialog open={step !== null} onClose={close} widthClassName={WIDTH}>
      <DialogHeader title="Move under…" onClose={close} />
      <form onSubmit={move}>
        <div className="space-y-2 px-6 py-4">
          <p className="text-[14px] text-site-ink/70">“{step?.label}” and the steps under it move together.</p>
          <Field label={<FieldName>Move under</FieldName>}>
            {(id) => (
              <Select id={id} fieldSize="dense" className="text-[14px]" value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">Choose a step</option>
                {targets.map((t) => <option key={t.id} value={t.id}>{t.label || 'Untitled step'}</option>)}
              </Select>
            )}
          </Field>
        </div>
        <Footer>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !to}>{busy ? 'Moving…' : 'Move'}</Button>
        </Footer>
      </form>
    </Dialog>
  );
}
