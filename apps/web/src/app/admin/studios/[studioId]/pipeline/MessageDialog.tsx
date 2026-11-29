'use client';

// One message to the ticked cold conversations. It starts from the last message sent here, can be filled from a quick reply, and
// keeps the quick reply's id only while its text is unchanged.
import { ChevronDown, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TokenChips, useTokenInsert } from '@/components/messages/TokenChips';
import { FOLLOWUP_TOKENS } from '@/components/messages/tokens';
import { Button } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Textarea } from '@/components/ui/Textarea';
import { api } from '@/lib/api';
import type { ColdLead, MessageTemplate } from '@/lib/types';
import { reengageAction, reengageDefaultsAction } from './actions';
import { REENGAGE_FALLBACK, coldName, namesLine } from './logic';

export function MessageDialog({ open, onClose, studioId, targets, onSent }: {
  open: boolean; onClose: () => void; studioId: string; targets: ColdLead[]; onSent: (ids: string[], sent: number) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [message, setMessage] = useState('');
  // The quick reply the text came from, if any; it only counts while the text still matches it.
  const [from, setFrom] = useState<{ id: string; body: string } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const insert = useTokenInsert(box, message, setMessage);

  useEffect(() => {
    if (!open) return;
    let gone = false;
    setLoading(true); setSending(false); setError(''); setNotice(''); setFrom(null); setMessage('');
    Promise.all([
      api<{ templates?: MessageTemplate[] }>(`/api/v1/studios/${studioId}/messaging/templates`).then((r) => r.templates ?? [], () => null),
      reengageDefaultsAction(studioId).catch(() => ({ ok: false as const, error: '' })),
    ]).then(([list, defaults]) => {
      if (gone) return;
      setTemplates(list ?? []);
      if (!defaults.ok) {
        setMessage(REENGAGE_FALLBACK);
        setNotice('Couldn’t load your saved message, so this starts from a general one.');
      } else {
        const { prefs } = defaults;
        const saved = prefs.templateId ? list?.find((t) => t.id === prefs.templateId) : undefined;
        const text = prefs.message || saved?.body || prefs.defaultGreeting || REENGAGE_FALLBACK;
        setMessage(text);
        if (saved && text === saved.body) setFrom({ id: saved.id, body: saved.body });
      }
      if (list === null) setNotice((n) => n || 'Couldn’t load your quick replies.');
      setLoading(false);
    });
    return () => { gone = true; };
  }, [open, studioId]);

  async function send() {
    if (!message.trim() || sending) return;
    setSending(true);
    setError('');
    const conversationIds = targets.map((t) => t.conversationId);
    try {
      const res = await reengageAction(studioId, { conversationIds, message, templateId: from && from.body === message ? from.id : null });
      if (res.ok) onSent(conversationIds, res.sent);
      else setError(res.error || 'Couldn’t send the message.');
    } catch {
      setError('Couldn’t send the message. Try again.');
    } finally {
      setSending(false);
    }
  }

  const n = targets.length;
  const title = `Message ${n} cold ${n === 1 ? 'conversation' : 'conversations'}`;
  return (
    <Dialog open={open} onClose={() => { if (!sending) onClose(); }} widthClassName="max-w-[540px] max-sm:[&_h2]:whitespace-normal max-sm:[&_h2]:text-[20px]">
      <DialogHeader title={title} onClose={() => { if (!sending) onClose(); }} />
      <div className="min-h-0 space-y-3 overflow-y-auto px-6 py-5">
        <p className="truncate text-[14px] text-site-ink/60">{namesLine(targets.map(coldName))}</p>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="cold-message" className="text-[14px] font-medium text-site-ink2">Message</label>
          <Combobox
            label="Quick replies" searchPlaceholder="Search quick replies" width={320} value={null}
            emptyText={templates.length === 0 ? 'No quick replies yet' : 'No matches'}
            items={templates.map((t) => ({ id: t.id, label: t.name, hint: t.body, tile: false }))}
            onChange={(id) => { const t = templates.find((x) => x.id === id); if (t) { setMessage(t.body); setFrom({ id: t.id, body: t.body }); } }}
            trigger={<Button variant="ghost" size="sm" disabled={loading} rightIcon={<ChevronDown className="h-4 w-4" />}>Use a quick reply</Button>}
          />
        </div>
        {loading
          ? <div aria-busy="true" aria-label="Loading your message" className="h-[104px] animate-pulse rounded-[10px] bg-site-ink/[.05]" />
          : <Textarea id="cold-message" ref={box} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} className="text-[15px]" autoFocus />}
        <TokenChips tokens={FOLLOWUP_TOKENS} onInsert={insert} disabled={loading} />
        <p className="text-[13px] text-site-ink/60">What you send here becomes the starting text next time.</p>
        {notice && <p className="text-[13px] text-amber-700">{notice}</p>}
        {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
      </div>
      <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
        <Button variant="secondary" disabled={sending} onClick={onClose}>Cancel</Button>
        <Button disabled={loading || sending || !message.trim() || n === 0} onClick={() => void send()} leftIcon={<Send className="h-4 w-4" />}>{sending ? 'Sending…' : `Send to ${n}`}</Button>
      </div>
    </Dialog>
  );
}
