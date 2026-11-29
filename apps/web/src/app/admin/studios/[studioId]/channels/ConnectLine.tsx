'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Plug } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { FieldError, FieldHint, Label } from '@/components/ui/Label';
import { ApiError, api } from '@/lib/api';

export function ConnectLine({ studioId, showToast }: { studioId: string; showToast: (msg: string) => void }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [channelAccessToken, setChannelAccessToken] = useState('');
  const [channelSecret, setChannelSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const getErrorMessage = (msg: string): string => {
    if (msg.includes('already connected')) return '🔴 This LINE channel is already connected to another studio. Disconnect it there first.';
    if (msg.includes('invalid channel access token')) return '🔴 Invalid channel access token. Double-check what the LINE Developers console gave you.';
    return `🔴 ${msg}`;
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api(`/api/v1/studios/${studioId}/messaging/channels/line`, {
        method: 'POST',
        json: { channelAccessToken, channelSecret },
      });
      setChannelAccessToken('');
      setChannelSecret('');
      showToast('LINE channel connected successfully.');
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setError(getErrorMessage(err.message));
      else setError(getErrorMessage('Could not connect.'));
    } finally {
      setSubmitting(false);
    }
  }

  if (!mounted) {
    return (
      <div className="space-y-3 py-2">
        <div className="h-10 rounded-lg border border-dashed border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40" />
        <div className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[color:var(--text-secondary,#6b6862)]">
        Connect a LINE Messaging API channel to send and receive DMs. Credentials are encrypted at rest.
      </p>
      <p className="rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:bg-slate-900/40 dark:text-slate-400">
        Unlike Telegram, LINE requires you to paste the webhook URL yourself: in the LINE Developers console, under your channel&rsquo;s
        Messaging API tab, set the Webhook URL to <code className="font-mono">https://&lt;your-domain&gt;/api/v1/webhooks/line</code> and
        turn &ldquo;Use webhook&rdquo; on, before connecting below.
      </p>
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <Label htmlFor="channelAccessToken">Channel Access Token</Label>
          <Input
            id="channelAccessToken"
            type="password"
            placeholder="Long-lived channel access token"
            required
            value={channelAccessToken}
            onChange={(e) => setChannelAccessToken(e.target.value)}
            className="font-mono text-xs"
            suppressHydrationWarning
            aria-describedby="channelAccessToken-hint"
          />
          <FieldHint id="channelAccessToken-hint">
            From the LINE Developers console → your channel → Messaging API tab → Channel access token.
          </FieldHint>
        </div>
        <div>
          <Label htmlFor="channelSecret">Channel Secret</Label>
          <Input
            id="channelSecret"
            type="password"
            placeholder="Channel secret"
            required
            value={channelSecret}
            onChange={(e) => setChannelSecret(e.target.value)}
            className="font-mono text-xs"
            suppressHydrationWarning
            aria-describedby="channelSecret-hint"
          />
          <FieldHint id="channelSecret-hint">
            From the same console → Basic settings tab → Channel secret. Used to verify inbound webhook signatures.
          </FieldHint>
        </div>
        <FieldError message={error ?? undefined} />
        <Button
          type="submit"
          className="w-full h-11"
          loading={submitting}
          leftIcon={<Plug className="h-4 w-4" />}
          aria-label="Connect LINE"
        >
          Connect LINE
        </Button>
      </form>
    </div>
  );
}
