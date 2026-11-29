'use client';

import * as Popover from '@radix-ui/react-popover';
import { Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { Textarea } from '@/components/ui/Textarea';
import { api } from '@/lib/api';
import { PLATFORM_SHORT, type PlatformName } from './data';

/**
 * "Write with AI": asks the business's own AI endpoint for post copy. On any failure, or an empty answer, it says so and
 * inserts nothing: no canned text. The result (text + hashtags) goes to `onResult`, which replaces the copy box.
 */
export function AiCopyPopover({ businessId, businessName, campaign, platform, onResult }: {
  businessId: string; businessName: string; campaign: string; platform: PlatformName | ''; onResult: (copy: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function generate() {
    if (!topic.trim() || !businessId) return;
    setBusy(true);
    setError(false);
    try {
      const where = platform ? `${PLATFORM_SHORT[platform]} post` : 'social media post';
      const prompt = `Write a ${where} for ${businessName}${campaign ? `, campaign "${campaign}"` : ''}. About: ${topic.trim()}. Plain text, no template variables.`;
      const res = await api<{ text?: string; hashtags?: string[] }>(`/api/v1/studios/${businessId}/messaging/ai/generate`, {
        method: 'POST', json: { prompt, type: 'social', platform: platform || 'Instagram' },
      });
      const text = res?.text?.trim();
      if (!text) throw new Error('empty');
      const tags = (res.hashtags ?? []).filter(Boolean).map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' ');
      onResult(tags ? `${text}\n\n${tags}` : text);
      setOpen(false);
      setTopic('');
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setError(false); }}>
      <Popover.Trigger asChild>
        <Button size="sm" variant="secondary" disabled={!businessId} leftIcon={<Sparkles className="h-3.5 w-3.5" />}>Write with AI</Button>
      </Popover.Trigger>
      <Popover.Portal>
        {/* z-[140]: above the sheet (the shared Dialog is z-[100]). */}
        <Popover.Content align="end" sideOffset={6} collisionPadding={12} className="z-[140] w-[min(360px,calc(100vw-24px))] rounded-[16px] border border-site-ink/[0.07] bg-white p-4 shadow-card-hover outline-none">
          <Label htmlFor={`${id}-topic`} className="text-[14px]">What is this post about?</Label>
          <Textarea id={`${id}-topic`} rows={3} autoFocus className="text-[15px]" placeholder="e.g. Weekend brunch is back, with new pastries" value={topic} onChange={(e) => setTopic(e.target.value)} />
          {error && <p role="alert" className="mt-2 text-[14px] text-red-600">Couldn’t write copy. Try again.</p>}
          <div className="mt-3 flex justify-end">
            <Button size="md" loading={busy} disabled={!topic.trim()} onClick={generate}>{busy ? 'Writing…' : 'Generate'}</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
