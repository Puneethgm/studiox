'use client';

// Test chat: ask the assistant a question the way a customer would and see how it answers from what is on this page. Nothing here
// creates a real conversation. A 448px sheet from the top bar's "Test chat" button; the transcript stays in sessionStorage per business
// (it survives closing the sheet and reloading, not closing the tab). Each reply lists its sources (each opens that document's text)
// and can be corrected with "This was wrong", which teaches the assistant for every future reply.

import { CircleCheck, Loader2, MessageSquareWarning, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Textarea } from '@/components/ui/Textarea';
import { cn } from '@/lib/cn';
import { sendTestChat, sendTestChatFeedback } from './kbActions';
import { friendlyError, hasName, parseMarkdownish } from './logic';

interface Turn { role: 'user' | 'assistant'; text: string; sources?: string[] }

const storageKey = (studioId: string) => `kb-test-chat:${studioId}`;
const timezone = (): string | undefined => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } };

function Bubble({ turn, question, studioId, files, onSource }: { turn: Turn; question: string; studioId: string; files: { name: string }[]; onSource: (name: string) => void }) {
  const user = turn.role === 'user';
  const segments = user ? null : parseMarkdownish(turn.text);
  const wide = segments?.some((s) => s.kind === 'table') ?? false;
  return (
    <li className={cn('flex flex-col gap-1', user ? 'items-end' : 'items-start')}>
      <span className="px-1 text-[12px] text-site-ink/60">{user ? 'You' : 'Assistant'}</span>
      <div className={cn('rounded-[16px] px-3.5 py-2.5 text-[15px] leading-6 text-site-ink2', user ? 'max-w-[85%] bg-[#EFEDEA]' : cn('bg-site-mint', wide ? 'max-w-full' : 'max-w-[85%]'))}>
        {!segments ? <div className="whitespace-pre-wrap break-words">{turn.text}</div> : (
          <div className="space-y-2">
            {segments.length === 0 && <span className="text-site-ink/60">(No reply)</span>}
            {segments.map((seg, i) => seg.kind === 'text' ? (
              <div key={i} className="whitespace-pre-wrap break-words">{seg.content}</div>
            ) : (
              <div key={i} className="overflow-x-auto">
                <table className="min-w-[260px] border-collapse text-[14px]">
                  <thead><tr>{seg.headers.map((h, hi) => <th key={hi} className="border border-site-ink/15 bg-white/50 px-2 py-1 text-left font-semibold">{h}</th>)}</tr></thead>
                  <tbody>{seg.rows.map((row, ri) => <tr key={ri}>{row.map((c, ci) => <td key={ci} className="border border-site-ink/15 px-2 py-1">{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </div>
      {!user && (
        <div className="flex w-full flex-col items-start gap-1.5 pl-1">
          {turn.sources && turn.sources.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-site-ink/60">
              Sources:
              {turn.sources.map((s, i) => hasName(files, s)
                ? <button key={i} type="button" onClick={() => onSource(s)} className="max-w-[240px] truncate rounded font-medium text-site-ink2 underline underline-offset-2 outline-none hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30">{s}</button>
                : <span key={i} className="max-w-[240px] truncate">{s}</span>)}
            </p>
          )}
          <Feedback studioId={studioId} question={question} originalReply={turn.text} />
        </div>
      )}
    </li>
  );
}

/** "This was wrong": what it should have said instead. The correction is kept for all future replies, live ones included. */
function Feedback({ studioId, question, originalReply }: { studioId: string; question: string; originalReply: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  if (saved) return <p className="inline-flex items-center gap-1.5 text-[13px] text-site-ink/70"><CircleCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />Saved. Future replies will use this.</p>;
  if (!open) return <Button variant="ghost" size="sm" className="-ml-2" leftIcon={<MessageSquareWarning className="h-4 w-4" />} onClick={() => setOpen(true)}>This was wrong</Button>;

  async function submit() {
    const correction = text.trim();
    if (!correction || saving) return;
    setSaving(true);
    setError('');
    try {
      const r = await sendTestChatFeedback(studioId, question, originalReply, correction);
      if (r.ok) setSaved(true); else setError(r.error);
    } catch (e) { setError(friendlyError(e, 'Couldn’t save that. Try again.')); }
    setSaving(false);
  }

  return (
    <div className="w-full space-y-2 rounded-[14px] border border-[var(--border-default)] bg-white p-3">
      <label htmlFor="kb-correction" className="block text-[14px] font-medium text-site-ink2">What should it have said instead?</label>
      <Textarea id="kb-correction" autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. We’re open 6am to 9pm, not 9am to 6pm." />
      {error && <p role="alert" className="text-[13px] font-medium text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
        <Button size="sm" loading={saving} disabled={!text.trim()} onClick={() => void submit()}>Save correction</Button>
      </div>
    </div>
  );
}

export function TestChatSheet({ open, onClose, studioId, files, onSource }: { open: boolean; onClose: () => void; studioId: string; files: { name: string }[]; onSource: (name: string) => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLLIElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [ready, setReady] = useState(false);

  // The transcript comes back from sessionStorage after mount (not during the first render, so the server and browser agree).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey(studioId));
      const saved = raw ? (JSON.parse(raw) as Turn[]) : [];
      if (Array.isArray(saved)) setTurns(saved.filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string'));
    } catch { /* private window or blocked storage: the chat just starts empty */ }
    setReady(true);
  }, [studioId]);
  useEffect(() => {
    if (!ready) return;
    try { if (turns.length) sessionStorage.setItem(storageKey(studioId), JSON.stringify(turns)); else sessionStorage.removeItem(storageKey(studioId)); } catch { /* see above */ }
  }, [turns, studioId, ready]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns, sending, open]);

  // The question grows to six lines, then scrolls.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input, open]);

  async function send() {
    const message = input.trim();
    if (!message || sending) return;
    const before = turns;
    setError('');
    setInput('');
    setTurns([...before, { role: 'user', text: message }]);
    setSending(true);
    try {
      // The API takes only role and text for the earlier turns (it refuses unknown fields), so the sources are left out.
      const r = await sendTestChat(studioId, message, before.map(({ role, text }) => ({ role, text })), timezone());
      if (r.ok) setTurns([...before, { role: 'user', text: message }, { role: 'assistant', text: r.reply, sources: r.sources }]);
      else { setTurns(before); setInput(message); setError(r.error); }
    } catch (e) {
      setTurns(before); setInput(message); setError(friendlyError(e));
    }
    setSending(false);
    setTimeout(() => box.current?.focus(), 0); // after the field is enabled again
  }

  return (
    <Dialog open={open} onClose={onClose} placement="right" widthClassName="max-lg:max-w-none max-lg:!rounded-none lg:max-w-[448px]">
      <DialogHeader title="Test chat" onClose={onClose} />
      <div className="flex shrink-0 items-center justify-between gap-3 px-6 pt-3">
        <p className="text-[14px] text-site-ink/70">Ask the way a customer would.</p>
        <Button variant="ghost" size="sm" disabled={turns.length === 0 || sending} onClick={() => { setTurns([]); setError(''); }}>Clear chat</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {turns.length === 0 && !error ? (
          <p className="py-10 text-center text-[14px] leading-6 text-site-ink/60">Ask a question to see how the assistant answers, using what’s on this page.</p>
        ) : (
          <ul className="space-y-4">
            {turns.map((t, i) => <Bubble key={i} turn={t} question={turns[i - 1]?.role === 'user' ? turns[i - 1]!.text : ''} studioId={studioId} files={files} onSource={onSource} />)}
            {sending && <li className="flex items-center gap-2 px-1 text-[14px] text-site-ink/60"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Thinking…</li>}
            <li ref={endRef} className="h-px" aria-hidden="true" />
          </ul>
        )}
        {error && <p role="alert" className="mt-3 text-[14px] font-medium text-red-600">{error}</p>}
      </div>
      <div className="flex shrink-0 items-end gap-2 border-t border-site-ink/[0.07] px-6 py-4">
        <Textarea
          ref={box} autoFocus rows={1} aria-label="Ask a test question" value={input} disabled={sending}
          className="min-h-0 max-h-36 flex-1 resize-none overflow-y-auto"
          placeholder="Ask a question… (Shift+Enter for a new line)"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
        />
        <Button leftIcon={<Send className="h-4 w-4" />} onClick={() => void send()} disabled={sending || !input.trim()}>Send</Button>
      </div>
    </Dialog>
  );
}
