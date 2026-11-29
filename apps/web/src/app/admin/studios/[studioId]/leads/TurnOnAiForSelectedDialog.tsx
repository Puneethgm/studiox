'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/toast';
import { enableAIForLeadsAction } from './actions';
import { useLeadSelection } from './LeadSelectionContext';

interface Outcome { turnedOn: number; failed: { id: string; name: string; reason: string }[] }

/**
 * Confirm, then turn on AI for exactly the ticked leads. Leads with "Do not disturb" are named up front (the API skips them),
 * and whatever the API refuses afterwards is listed here instead of being dropped. If everything worked it just closes
 * (with a toast, and the selection cleared); if some failed it stays open on the list until "Done".
 */
export function TurnOnAiForSelectedDialog({ open, onClose, studioId }: { open: boolean; onClose: () => void; studioId: string }) {
  const router = useRouter();
  const { selected, meta, clear } = useLeadSelection();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => { if (open) { setError(null); setOutcome(null); } }, [open]);

  const n = selected.size;
  const dnd = [...selected].filter((id) => meta.get(id)?.dnd).length;
  const word = (k: number) => (k === 1 ? 'lead' : 'leads');
  const close = () => { if (loading) return; if (outcome) clear(); onClose(); };

  async function confirm() {
    setLoading(true);
    setError(null);
    try {
      const res = await enableAIForLeadsAction(studioId, [...selected]);
      if (!res.ok) { setError(res.error || 'Couldn’t turn on AI.'); toast(res.error || 'Couldn’t turn on AI.', 'error'); return; }
      const failed = Object.entries(res.errors ?? {}).map(([id, reason]) => ({ id, name: meta.get(id)?.name || 'A lead', reason }));
      const turnedOn = res.enqueued ?? n - failed.length;
      router.refresh();
      if (failed.length === 0) {
        toast(res.message || `Turned on AI for ${turnedOn} ${word(turnedOn)}.`);
        clear();
        onClose();
      } else {
        toast(`Turned on AI for ${turnedOn} ${word(turnedOn)}. ${failed.length} couldn’t be turned on.`, turnedOn ? 'ok' : 'error');
        setOutcome({ turnedOn, failed });
      }
    } catch {
      setError('Couldn’t turn on AI. Try again.');
      toast('Couldn’t turn on AI. Try again.', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onClose={close} widthClassName="max-w-[480px]">
      <DialogHeader icon={<TriangleAlert className="text-amber-700" />} title={outcome ? 'Result' : `Turn on AI for ${n} ${word(n)}?`} onClose={close} />
      <div className="space-y-3 overflow-y-auto px-6 py-5 text-[15px] leading-6 text-site-ink2">
        {outcome ? (
          <>
            <p>{outcome.turnedOn > 0 ? `Turned on AI for ${outcome.turnedOn} ${word(outcome.turnedOn)}.` : 'AI wasn’t turned on for any of them.'}</p>
            <div>
              <p className="font-medium">{outcome.failed.length} couldn’t be turned on:</p>
              <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto text-[14px] leading-5 text-site-ink/70">
                {outcome.failed.map((f) => <li key={f.id}><span className="text-site-ink2">{f.name}</span>: {f.reason}</li>)}
              </ul>
            </div>
          </>
        ) : (
          <>
            <p>Each one gets a real WhatsApp message now: a context-aware follow-up if they already have a conversation, or the normal greeting if not. Sends go out spaced apart, not all at once. This can’t be undone.</p>
            {dnd > 0 && <p className="rounded-[12px] bg-site-butter/60 px-4 py-3 text-[14px] leading-5">{dnd} of these {dnd === 1 ? 'has' : 'have'} Do not disturb on and will be skipped.</p>}
            {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
          </>
        )}
      </div>
      <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
        {outcome ? <Button onClick={close}>Done</Button> : (
          <>
            <Button variant="ghost" disabled={loading} onClick={close}>Cancel</Button>
            <Button loading={loading} disabled={n === 0} onClick={() => void confirm()}>Yes, turn on AI</Button>
          </>
        )}
      </div>
    </Dialog>
  );
}
