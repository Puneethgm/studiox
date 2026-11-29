'use client';

// "New quick reply" / "Edit quick reply" (15d). Name and message are required; no channel ticked means every channel.

import * as Popover from '@radix-ui/react-popover';
import { Sparkles } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { KindLogo } from '@/app/admin/studios/[studioId]/channels/KindLogo';
import { TokenChips, useTokenInsert } from '@/components/messages/TokenChips';
import { FOLLOWUP_TOKENS } from '@/components/messages/tokens';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { api } from '@/lib/api';
import type { Attachment } from '@/lib/types';
import { attachmentName, sortKinds } from './logic';
import type { Template } from './model';
import { REPLY_CHANNELS, errorText, isTicked, tickChannel } from './toolLogic';
import { ERROR, LABEL, MediaBox, useDiscardGuard } from './toolParts';
import type { ReplyContent } from './useQuickReplies';

const FORM_ID = 'quick-reply-form';

export function QuickReplySheet({ studioId, reply, onClose, onSave }: {
  studioId: string;
  /** The one being edited, or null for a new one. */
  reply: Template | null;
  onClose: () => void;
  onSave: (id: string | null, content: ReplyContent) => Promise<void>;
}) {
  const uid = useId();
  const [start] = useState(() => ({ name: reply?.name ?? '', body: reply?.body ?? '', kinds: reply?.channelKinds ?? [], media: reply?.attachments?.[0] ?? null as Attachment | null }));
  const [name, setName] = useState(start.name);
  const [body, setBody] = useState(start.body);
  const [kinds, setKinds] = useState<string[]>(start.kinds);
  const [media, setMedia] = useState<Attachment | null>(start.media);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const insert = useTokenInsert(box, body, setBody);

  const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();
  const dirty = name !== start.name || body !== start.body || !same(kinds, start.kinds) || JSON.stringify(media) !== JSON.stringify(start.media);
  const close = useDiscardGuard('quick reply', dirty, saving, onClose);

  const nameError = tried && !name.trim() ? 'Give it a name.' : '';
  const bodyError = tried && !body.trim() ? 'Write the message.' : '';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!name.trim() || !body.trim() || uploading) return;
    setSaving(true);
    setFormError('');
    try {
      await onSave(reply?.id ?? null, {
        name: name.trim(), body: body.trim(), channelKinds: sortKinds(kinds as Parameters<typeof sortKinds>[0]),
        attachments: media ? [{ type: media.type, url: media.url, name: media.name ?? attachmentName(media) }] : [],
      });
      onClose();
    } catch (err) {
      setFormError(errorText(err, 'Couldn’t save the quick reply. Try again.'));
      setSaving(false);
    }
  }

  return (
    <Sheet
      open onClose={close} fullBelow="sm" title={reply ? 'Edit quick reply' : 'New quick reply'}
      footer={<>
        <Button variant="secondary" disabled={saving} onClick={() => void close()}>Cancel</Button>
        <Button type="submit" form={FORM_ID} disabled={saving || uploading}>{saving ? 'Saving…' : 'Save quick reply'}</Button>
      </>}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="space-y-5">
        <div>
          <label htmlFor={`${uid}-name`} className={LABEL}>Name</label>
          <Input id={`${uid}-name`} className="text-[14px]" aria-required="true" autoComplete="off" placeholder="e.g. Booking reminder" value={name} invalid={!!nameError} aria-describedby={nameError ? `${uid}-name-error` : undefined} onChange={(e) => setName(e.target.value)} />
          {nameError && <p id={`${uid}-name-error`} role="alert" className={ERROR}>{nameError}</p>}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <label htmlFor={`${uid}-body`} className="text-[14px] font-medium text-site-ink2">Message</label>
            <AiPopover studioId={studioId} onText={setBody} />
          </div>
          <Textarea ref={box} id={`${uid}-body`} rows={6} className="text-[14px] leading-5" aria-required="true" placeholder="Write the answer you send often" value={body} invalid={!!bodyError} aria-describedby={bodyError ? `${uid}-body-error` : undefined} onChange={(e) => setBody(e.target.value)} />
          {bodyError && <p id={`${uid}-body-error`} role="alert" className={ERROR}>{bodyError}</p>}
          <TokenChips plus tokens={FOLLOWUP_TOKENS} onInsert={insert} className="mt-2" />
        </div>

        <MediaBox studioId={studioId} value={media} onChange={setMedia} onBusy={setUploading} />

        <fieldset aria-describedby={`${uid}-channels-hint`}>
          <legend className={LABEL}>Channels</legend>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {REPLY_CHANNELS.map((c) => (
              <label key={c.id} className="flex h-8 min-w-0 cursor-pointer items-center gap-2.5 text-[14px] text-site-ink2">
                <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-[#121318]" checked={isTicked(kinds, c)} onChange={(e) => setKinds((k) => tickChannel(k, c, e.target.checked))} />
                <span aria-hidden="true" className="flex shrink-0"><KindLogo kind={c.kinds[0]!} /></span>
                <span className="truncate">{c.label}</span>
              </label>
            ))}
          </div>
          <p id={`${uid}-channels-hint`} className="mt-1.5 text-[13px] text-site-ink/55">Leave all unticked to use it everywhere</p>
        </fieldset>

        {formError && <p role="alert" className={ERROR}>{formError}</p>}
      </form>
    </Sheet>
  );
}

/** "Write with AI": says what it's about, and the answer replaces the message. A failure or an empty answer changes nothing. */
function AiPopover({ studioId, onText }: { studioId: string; onText: (body: string) => void }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function generate() {
    if (!topic.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api<{ body?: string }>(`/api/v1/studios/${studioId}/messaging/ai/generate`, { method: 'POST', json: { prompt: topic.trim() } });
      if (!res?.body?.trim()) throw new Error('Nothing came back. Try describing it another way.');
      onText(res.body.trim());
      setOpen(false);
      setTopic('');
    } catch (e) {
      setError(errorText(e, 'Couldn’t write it. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setError(''); }}>
      <Popover.Trigger asChild>
        <Button size="sm" variant="secondary" leftIcon={<Sparkles className="h-3.5 w-3.5" />}>Write with AI</Button>
      </Popover.Trigger>
      <Popover.Portal>
        {/* z-[140]: above the sheet (the shared Dialog is z-[100]). */}
        <Popover.Content align="end" sideOffset={6} collisionPadding={12} className="z-[140] w-[min(340px,calc(100vw-24px))] rounded-[14px] border border-site-ink/[0.07] bg-white p-3.5 shadow-card-hover outline-none">
          <label htmlFor={`${uid}-topic`} className={LABEL}>What is it about?</label>
          <Textarea id={`${uid}-topic`} rows={3} autoFocus className="text-[14px] leading-5" placeholder="e.g. A friendly reminder about this weekend’s brunch offer" value={topic} onChange={(e) => setTopic(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void generate(); } }} />
          {error && <p role="alert" className={ERROR}>{error}</p>}
          <div className="mt-2.5 flex justify-end">
            <Button size="sm" disabled={busy || !topic.trim()} onClick={() => void generate()}>{busy ? 'Writing…' : 'Generate'}</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
