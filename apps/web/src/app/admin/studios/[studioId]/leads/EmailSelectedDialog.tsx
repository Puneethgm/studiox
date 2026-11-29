'use client';

// Emails exactly the ticked leads via the studio's connected Email (SMTP) channel, reusing the Broadcasts backend
// (emailSelectedLeadsAction). apps/web-only addition alongside TurnOnAiForSelectedDialog — not part of the
// web-developer-handoff design, kept because it's real, already-wired functionality (git history: lead
// broadcast emailing), just ported to the new Dialog chrome.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { toast } from '@/components/ui/toast';
import { emailSelectedLeadsAction } from './actions';
import { useLeadSelection } from './LeadSelectionContext';

export function EmailSelectedDialog({ open, onClose, studioId }: { open: boolean; onClose: () => void; studioId: string }) {
  const router = useRouter();
  const { selected, clear } = useLeadSelection();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = selected.size;
  const close = () => { if (loading) return; setSubject(''); setBody(''); setError(null); onClose(); };

  async function send() {
    setLoading(true);
    setError(null);
    try {
      const res = await emailSelectedLeadsAction(studioId, [...selected], subject, body);
      if (!res.ok) { setError(res.error || 'Couldn’t send the email.'); toast(res.error || 'Couldn’t send the email.', 'error'); return; }
      toast(`Scheduled to ${res.totalCount ?? n} lead${(res.totalCount ?? n) === 1 ? '' : 's'}.`);
      router.refresh();
      clear();
      close();
    } catch {
      setError('Couldn’t send the email. Try again.');
      toast('Couldn’t send the email. Try again.', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onClose={close} widthClassName="max-w-[520px]">
      <DialogHeader icon={<Mail />} title={`Email ${n} ${n === 1 ? 'lead' : 'leads'}`} onClose={close} />
      <div className="space-y-4 overflow-y-auto px-6 py-5">
        <p className="text-[14px] leading-5 text-site-ink/70">
          Sends via your studio’s connected Email (SMTP) channel. Leads without an email address on file are skipped. Sends go out paced, not all at once.
        </p>
        <Field label="Subject">
          {(id, d) => <Input id={id} aria-describedby={d} className="text-[15px]" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject line" />}
        </Field>
        <Field label="Message">
          {(id, d) => (
            <textarea
              id={id} aria-describedby={d} rows={6} value={body} onChange={(e) => setBody(e.target.value)}
              placeholder="Write your message..."
              className="w-full rounded-[12px] border border-[var(--border-default)] bg-white px-3.5 py-2.5 text-[15px] text-[var(--text-primary)] outline-none focus:border-site-ink2"
            />
          )}
        </Field>
        {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
      </div>
      <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
        <Button variant="ghost" disabled={loading} onClick={close}>Cancel</Button>
        <Button loading={loading} disabled={!subject.trim() || !body.trim()} onClick={() => void send()}>Send</Button>
      </div>
    </Dialog>
  );
}
