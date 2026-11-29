'use client';

// The message box. Its text and attached file belong to one chat (the draft is passed in), so switching chats never carries
// them across. Enter sends, Shift+Enter starts a new line.

import { CalendarDays, FileText, Link2, Loader2, MessageCircle, Paperclip, Send, X } from 'lucide-react';
import Link from 'next/link';
import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Button, buttonClass } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Tooltip } from '@/components/ui/Tooltip';
import { ApiError, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Studio } from '@/lib/types';
import { attachmentKind, attachmentName, fileSize, openingHoursMessage, quickRepliesFor, trackedLinkUrl } from './logic';
import type { InboxAttachment, InboxConversation, Template, TriggerLink } from './model';
import { PickList } from './PickList';

export interface Draft { text: string; attachment?: InboxAttachment }
export const EMPTY_DRAFT: Draft = { text: '' };

const PUBLIC_API = process.env.NEXT_PUBLIC_API_URL;
const ACCEPT = 'image/*,video/*,.pdf,.doc,.docx';
const MAX_ROWS = 6, LINE = 20, PAD = 20;

export function Composer({ studioId, conv, draft, onDraft, onSend, templates, links, studio }: {
  studioId: string;
  conv: InboxConversation;
  draft: Draft;
  /** Change one chat's draft (an upload may finish after you've moved to another). */
  onDraft: (conversationId: string, change: (d: Draft) => Draft) => void;
  onSend: (conversationId: string, body: string, attachments: InboxAttachment[]) => void;
  templates: Template[];
  links: TriggerLink[];
  studio?: Studio;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string[]>([]);
  const [problem, setProblem] = useState<{ id: string; text: ReactNode } | null>(null);
  const busy = uploading.includes(conv.id);
  const text = draft.text ?? '';
  const attached = draft.attachment?.url ? draft.attachment : undefined;
  const ready = (!!text.trim() || !!attached) && !busy;

  useEffect(() => setProblem(null), [conv.id]);
  useEffect(() => { if (window.matchMedia('(min-width: 1024px)').matches) box.current?.focus(); }, [conv.id]);
  // Grows from one line to six, then scrolls.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = MAX_ROWS * LINE + PAD;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [text, conv.id]);

  const write = (next: string) => onDraft(conv.id, (d) => ({ ...d, text: next }));
  const append = (add: string, between = '\n') => { onDraft(conv.id, (d) => ({ ...d, text: d.text ? `${d.text.replace(/\s+$/, '')}${between}${add}` : add })); setProblem(null); };

  function send() {
    if (!ready) return;
    onSend(conv.id, text.trim(), attached ? [{ type: attached.type, url: attached.url, name: attached.name }] : []);
    onDraft(conv.id, () => EMPTY_DRAFT); // a message that fails stays in the thread with Retry, so nothing is lost
    setProblem(null);
  }

  async function upload(f: File) {
    const id = conv.id;
    setUploading((u) => [...u, id]);
    setProblem(null);
    try {
      const form = new FormData();
      form.append('file', f);
      const res = await api<{ url?: string; filename?: string }>(`/api/v1/studios/${studioId}/messaging/upload`, { method: 'POST', body: form });
      if (!res?.url) throw new Error('The upload didn’t return a file. Try again.');
      const type = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : 'document';
      onDraft(id, (d) => ({ ...d, attachment: { type, url: res.url, name: res.filename || f.name, size: f.size } }));
    } catch (e) {
      setProblem({ id, text: e instanceof ApiError || (e instanceof Error && e.message) ? e.message : 'Upload failed. Try again.' });
    } finally {
      setUploading((u) => u.filter((x) => x !== id));
    }
  }

  function addHours() {
    const message = openingHoursMessage(studio?.availabilitySlots, studio?.availabilityTimezone);
    if (message === null) setProblem({ id: conv.id, text: <><Link href={`/admin/studios/${studioId}/settings/availability`} className="font-medium underline underline-offset-2">Add your opening hours in Settings</Link> to send them from here.</> });
    else if (!message) setProblem({ id: conv.id, text: 'There are no opening times in the next 7 days.' });
    else { append(message, '\n\n'); box.current?.focus(); }
  }

  const replies = quickRepliesFor(templates, conv.channelKind);
  const tracked = links.flatMap((l) => { const url = trackedLinkUrl(l, conv.leadId, PUBLIC_API); return url ? [{ id: l.id, label: l.name, sub: l.url, url }] : []; });
  // Tracked links are only offered when there's a public address to send.
  const canTrack = tracked.length > 0 || (!!PUBLIC_API && links.length === 0);

  return (
    <footer className="shrink-0 border-t border-[var(--border-default)] bg-white px-3 pb-2 pt-3 [container-type:inline-size] sm:px-4">
      <input ref={file} type="file" accept={ACCEPT} className="hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
      <div className="rounded-[12px] border border-[var(--border-default)] bg-white transition-[border-color,box-shadow] focus-within:border-site-ink/30 focus-within:ring-4 focus-within:ring-site-ink2/[.05]">
        {(attached || busy) && (
          <div className="flex px-2.5 pt-2.5">
            {busy ? (
              <span className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-[#EFEDEA] px-3 text-[14px] text-site-ink/70" role="status"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Uploading…</span>
            ) : attached && (
              <span className="inline-flex h-11 max-w-full items-center gap-2.5 rounded-[10px] bg-[#EFEDEA] py-1 pl-1.5 pr-1">
                {attachmentKind(attached) === 'image'
                  // eslint-disable-next-line @next/next/no-img-element -- the upload's own preview
                  ? <img src={attached.url} alt="" className="h-8 w-8 rounded-[7px] object-cover" />
                  : <FileText className="ml-1 h-5 w-5 shrink-0 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" />}
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium leading-4">{attachmentName(attached)}</span>
                  {fileSize(attached.size) && <span className="block text-[12px] leading-4 text-site-ink/55">{fileSize(attached.size)}</span>}
                </span>
                <IconButton label="Remove attachment" onClick={() => onDraft(conv.id, (d) => ({ text: d.text }))}><X /></IconButton>
              </span>
            )}
          </div>
        )}
        <textarea ref={box} rows={1} value={text} aria-label="Message" placeholder="Write a message…" className="block min-h-[44px] w-full resize-none bg-transparent px-3 py-2.5 text-[14px] leading-5 text-site-ink2 outline-none placeholder:text-zinc-400"
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      </div>

      <div className="mt-2 flex items-center gap-2">
        <Tooltip label="Attach a file"><span><IconButton label="Attach a file" disabled={busy} onClick={() => file.current?.click()} className="rounded-[10px] border border-[var(--border-default)] bg-white"><Paperclip /></IconButton></span></Tooltip>
        <PickList label="Quick replies" search="Search quick replies" empty="No quick replies for this channel."
          items={replies.map((t) => ({ id: t.id, label: t.name, sub: t.body }))}
          onPick={(id) => {
            const t = replies.find((x) => x.id === id);
            if (!t) return;
            const media = t.attachments?.[0];
            onDraft(conv.id, (d) => ({ text: d.text ? `${d.text}\n${t.body}` : t.body, attachment: media?.url ? { type: media.type || 'image', url: media.url, name: media.name || attachmentName(media) } : d.attachment }));
          }}
          after={box}
          trigger={<ToolButton icon={<MessageCircle className="h-4 w-4" />} label="Quick reply" />} />
        {canTrack && (
          <PickList label="Tracked links" search="Search tracked links" empty="No tracked links yet." items={tracked} after={box}
            onPick={(id) => { const l = tracked.find((x) => x.id === id); if (l) append(l.url, ' '); }}
            trigger={<ToolButton icon={<Link2 className="h-4 w-4" />} label="Tracked link" />} />
        )}
        <ToolButton icon={<CalendarDays className="h-4 w-4" />} label="Opening hours" onClick={addHours} />
        <Button size="sm" className="ml-auto h-8 rounded-[10px] px-4" disabled={!ready} onClick={send} leftIcon={<Send className="h-3.5 w-3.5" />}>Send</Button>
      </div>
      {problem?.id === conv.id && <p role="alert" className="mt-1.5 text-[13px] leading-4 text-red-700">{problem.text}</p>}
      <p className="mt-1.5 text-[12px] leading-4 text-site-ink/50 max-sm:hidden">Enter to send · Shift + Enter for a new line</p>
    </footer>
  );
}

/** A composer tool: icon and name when the chat column is wide enough for all of them (it is narrow below 1280px, and at 1280 with Details open), else the icon with a tooltip. */
const ToolButton = forwardRef<HTMLButtonElement, { icon: ReactNode; label: string } & ButtonHTMLAttributes<HTMLButtonElement>>(function ToolButton({ icon, label, className, ...rest }, ref) {
  return (
    <button ref={ref} type="button" aria-label={label} title={label} className={cn(buttonClass('secondary', 'sm'), 'h-8 gap-1.5 rounded-[10px] px-2.5', className)} {...rest}>
      {icon}<span className="hidden [@container(min-width:560px)]:inline">{label}</span>
    </button>
  );
});
