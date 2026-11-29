'use client';

// "Delete lead?" as a dialog that stays open while it works: a spinner on Delete, and the server's refusal (a lead with payment
// history can't be deleted) shown inside it. The Leads table's row menu uses the shared confirm around the same words (deleteLead.tsx).
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { deleteLeadAction } from './actions';

export function DeleteLeadDialog({ studioId, lead, onClose, onDeleted }: {
  studioId: string;
  /** The lead to delete; null closes the dialog. */
  lead: { id: string; name: string } | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setBusy(false); setError(''); }, [lead?.id]);

  async function remove() {
    if (!lead) return;
    setBusy(true);
    setError('');
    try {
      const res = await deleteLeadAction(studioId, lead.id);
      if (!res.ok) { setError(res.error || 'Couldn’t delete the lead.'); setBusy(false); return; }
      onDeleted(lead.id);
    } catch {
      setError('Couldn’t delete the lead. Try again.');
      setBusy(false);
    }
  }

  return (
    <Dialog open={lead !== null} onClose={() => { if (!busy) onClose(); }} widthClassName="max-w-[440px]">
      <DialogHeader icon={<Trash2 className="text-rose-600" />} title="Delete lead?" onClose={() => { if (!busy) onClose(); }} />
      <div className="space-y-3 px-6 py-5 text-[14px] leading-6 text-site-ink/70">
        <p>
          Permanently delete {lead?.name ? <strong className="font-medium text-site-ink2">{lead.name}</strong> : 'this lead'}? This can’t be undone. Their conversation
          history is kept, but the lead record itself is gone.
        </p>
        {error && <p role="alert" className="rounded-[12px] bg-red-50 px-3.5 py-2.5 text-[13px] font-medium text-red-700">{error}</p>}
      </div>
      <div className="flex justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="danger" loading={busy} onClick={() => void remove()}>Delete</Button>
      </div>
    </Dialog>
  );
}
