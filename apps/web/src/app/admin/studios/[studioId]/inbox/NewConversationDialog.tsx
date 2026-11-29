'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, buttonClass } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { ApiError } from '@/lib/api';
import type { ChannelKind } from '@/lib/types';
import { CONTACT_RULES, channelOptionLabel } from './logic';

/** Start a chat: pick a connected channel, then the number or ID that channel needs. */
export function NewConversationDialog({ studioId, kinds, preferred, onClose, onCreate }: {
  studioId: string;
  /** Connected channels that can start a chat. */
  kinds: ChannelKind[];
  preferred?: ChannelKind | '';
  onClose: () => void;
  onCreate: (kind: ChannelKind, value: string) => Promise<void>;
}) {
  const [picked, setPicked] = useState<ChannelKind | ''>('');
  const kind = picked || (preferred && kinds.includes(preferred) ? preferred : kinds[0]);
  const rule = kind ? CONTACT_RULES[kind] : undefined;
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!kind || !rule || busy) return;
    const text = value.trim();
    const problem = text ? rule.check(text) : `Enter the ${rule.field.toLowerCase()}.`;
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    try {
      await onCreate(kind, text);
    } catch (err) {
      setError(err instanceof ApiError || (err instanceof Error && err.message) ? err.message : 'Couldn’t start the conversation. Try again.');
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} widthClassName="max-w-md">
      <DialogHeader title="New conversation" onClose={onClose} />
      {!kind || !rule ? (
        <div className="space-y-4 px-6 py-5">
          <p className="text-[14px] leading-5 text-site-ink/70">Connect WhatsApp, SMS, Telegram, Instagram or Messenger to start a conversation from here.</p>
          <Link href={`/admin/studios/${studioId}/channels`} className={buttonClass('primary', 'md')}>Go to Channels</Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="space-y-4 px-6 py-5">
            <div>
              <Label htmlFor="new-chat-channel">Channel</Label>
              <Select id="new-chat-channel" value={kind} onChange={(e) => { setPicked(e.target.value as ChannelKind); setError(''); }}>
                {kinds.map((k) => <option key={k} value={k}>{channelOptionLabel(k, kinds)}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor="new-chat-to">{rule.field}</Label>
              <Input id="new-chat-to" autoFocus value={value} placeholder={rule.placeholder} invalid={!!error} aria-describedby="new-chat-hint" onChange={(e) => { setValue(e.target.value); setError(''); }} />
              <p id="new-chat-hint" className={error ? 'mt-1.5 text-[13px] leading-4 text-red-600' : 'mt-1.5 text-[13px] leading-4 text-site-ink/60'} role={error ? 'alert' : undefined}>{error || rule.hint}</p>
            </div>
          </div>
          <div className="flex justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Start conversation</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
