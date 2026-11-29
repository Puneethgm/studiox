'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Sparkles, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { LEAD_STATUS_LABELS, type LeadStatus } from '@/lib/types';
import { enableAutoContactForStatusAction } from './actions';
import { STATUS_TABS } from './data';

const STATUSES = STATUS_TABS.filter((t) => t.key).map((t) => t.key as LeadStatus);

/**
 * "Turn on AI by status": tick the statuses, then every lead at one of them that hasn't been contacted yet gets the AI's
 * opening message. Two steps (Continue, then Yes) and the warning stays up through both, naming the statuses.
 */
export function TurnOnAiByStatusDialog({ open, onClose, studioId }: { open: boolean; onClose: () => void; studioId: string }) {
  const router = useRouter();
  const [picked, setPicked] = useState<LeadStatus[]>(['new']);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each time it opens it starts fresh: New ticked, first step.
  useEffect(() => { if (open) { setPicked(['new']); setConfirming(false); setError(null); } }, [open]);

  const close = () => { if (!loading) onClose(); };
  const toggle = (s: LeadStatus) => { setConfirming(false); setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s])); };

  async function confirm() {
    setLoading(true);
    setError(null);
    try {
      const res = await enableAutoContactForStatusAction(studioId, picked);
      if (res.ok) {
        toast(res.message || `Turned on AI for ${res.enqueued ?? 0} ${res.enqueued === 1 ? 'lead' : 'leads'}.`);
        router.refresh();
        onClose();
      } else {
        setError(res.error || 'Couldn’t turn on AI.');
        toast(res.error || 'Couldn’t turn on AI.', 'error');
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
      <DialogHeader icon={<Sparkles />} title="Turn on AI by status" onClose={close} />
      <div className="space-y-4 overflow-y-auto px-6 py-5">
        <fieldset>
          <legend className="mb-2 text-[14px] font-medium text-site-ink2">Lead statuses to connect</legend>
          <div className="grid grid-cols-2 gap-2">
            {STATUSES.map((s) => {
              const on = picked.includes(s);
              return (
                <label key={s} className={cn('flex h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 text-[15px] text-site-ink2 transition-colors', on ? 'border-site-ink2 bg-site-ink/[.04]' : 'border-[var(--border-default)] hover:border-zinc-300')}>
                  <input type="checkbox" checked={on} onChange={() => toggle(s)} className="h-4 w-4 cursor-pointer accent-site-ink2" />
                  {LEAD_STATUS_LABELS[s]}
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-[13px] leading-5 text-site-ink/60">Only leads currently at a checked status, and not already contacted, will be connected. Nothing happens to leads at any other status.</p>
        </fieldset>

        {picked.length > 0 && (
          <div role="note" className="flex items-start gap-2.5 rounded-[12px] bg-site-butter/60 px-4 py-3 text-[14px] leading-5 text-site-ink2">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>This will immediately WhatsApp every eligible lead at {picked.map((s) => `“${LEAD_STATUS_LABELS[s]}”`).join(', ')} with the automatic opening message. This can’t be undone.</span>
          </div>
        )}
        {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
      </div>
      <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
        <Button variant="ghost" disabled={loading} onClick={close}>Cancel</Button>
        {confirming
          ? <Button loading={loading} onClick={() => void confirm()}>Yes, turn on AI</Button>
          : <Button disabled={picked.length === 0} onClick={() => setConfirming(true)}>Continue</Button>}
      </div>
    </Dialog>
  );
}
