'use client';

import { Check, Copy } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { gatewayMode, isConnected, maskAccount, type Gateway } from './lib';

export type GatewayState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; gateway: Gateway };

const panel = 'site-shadow-block rounded-[24px] bg-white p-5 sm:p-6';

/** The webhook URL to paste into Stripe: a mono box, a Copy button and the one-line hint. */
export function WebhookUrl({ url }: { url: string }) {
  async function copy() {
    try { await navigator.clipboard.writeText(url); toast('Webhook URL copied'); } catch { toast('Couldn’t copy. Select the URL and copy it by hand.', 'error'); }
  }
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[14px] text-site-ink2">Webhook URL</p>
        <Button variant="ghost" size="sm" onClick={() => void copy()} disabled={!url} leftIcon={<Copy className="h-4 w-4" />} className="-mr-2">Copy</Button>
      </div>
      <code className="mt-1 block select-all break-all rounded-[10px] border border-[var(--border-default)] bg-site-paper px-3 py-2 font-mono text-[13px] leading-[18px] text-site-ink2">{url || '…'}</code>
      <p className="mt-1.5 text-[13px] text-site-ink/60">Add this URL in Stripe under Developers › Webhooks.</p>
    </div>
  );
}

/**
 * A CSS payment card (ink gradient, paper grain, chip, official Stripe mark) and its status. Platform payments use the defaults;
 * a business passes its own `title` / `intro` / `statusLine`, a `webhookUrl` to show, and `onDisconnect` to offer a red Disconnect.
 */
export function GatewayCard({ state, onEdit, onRetry, title = 'Platform gateway', intro, statusLine = 'Connected · routing every business plan', webhookUrl, webhookChip = 'Webhook', onDisconnect, disconnecting }: {
  state: GatewayState; onEdit: () => void; onRetry: () => void;
  title?: string; intro?: string; statusLine?: string; webhookUrl?: string; webhookChip?: string; onDisconnect?: () => void; disconnecting?: boolean;
}) {
  return (
    <section className={panel} aria-label={title}>
      <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.015em] text-site-ink2">{title}</h2>
      {intro && <p className="mt-1.5 text-[14px] leading-5 text-site-ink/60">{intro}</p>}
      {state.status === 'loading' && (
        <div className="mt-4 animate-pulse space-y-3" aria-busy="true">
          <div className="h-[160px] rounded-[14px] bg-site-ink/[0.06]" />
          <div className="flex gap-2"><div className="h-8 w-28 rounded-full bg-site-ink/[0.06]" /><div className="h-8 w-28 rounded-full bg-site-ink/[0.06]" /></div>
          <div className="h-10 rounded-full bg-site-ink/[0.06]" />
        </div>
      )}
      {state.status === 'error' && (
        <div className="mt-4 rounded-[14px] border border-dashed border-site-ink/20 px-4 py-8 text-center">
          <p className="text-[15px] font-medium text-site-ink2">Couldn’t load the gateway</p>
          <p className="mt-1 text-[13px] text-site-ink/60">Check your connection and try again.</p>
          <Button variant="glass" onClick={onRetry} className="mt-4">Try again</Button>
        </div>
      )}
      {state.status === 'ready' && (isConnected(state.gateway)
        ? <Connected gateway={state.gateway} onEdit={onEdit} statusLine={statusLine} webhookUrl={webhookUrl} webhookChip={webhookChip} onDisconnect={onDisconnect} disconnecting={disconnecting} />
        : <NotConnected onEdit={onEdit} />)}
    </section>
  );
}

function Connected({ gateway, onEdit, statusLine, webhookUrl, webhookChip, onDisconnect, disconnecting }: { gateway: Gateway; onEdit: () => void; statusLine: string; webhookUrl?: string; webhookChip: string; onDisconnect?: () => void; disconnecting?: boolean }) {
  const mode = gatewayMode(gateway.stripePublishableKey);
  const chips: [string, boolean][] = [['Secret key', gateway.hasStripeSecretKey], [webhookChip, gateway.hasStripeWebhookSecret]];
  return (
    <>
      <div className="relative mt-4 h-[160px] overflow-hidden rounded-[14px] bg-[linear-gradient(135deg,#121318,#2A2B31)] p-4 text-white shadow-[0_14px_30px_-14px_rgba(18,19,24,.6)]">
        {/* paper grain, screen-blended at 10% */}
        <span aria-hidden className="pointer-events-none absolute inset-0 bg-[url('/assets/paper-texture.webp')] bg-[length:298px_211px] opacity-10 mix-blend-screen" />
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/[0.05]" />
        <div className="relative flex items-start justify-between">
          {/* CSS chip */}
          <span aria-hidden className="relative block h-[30px] w-[40px] overflow-hidden rounded-[7px] bg-[linear-gradient(135deg,#F6D98B,#D9A93C)]">
            <span className="absolute inset-x-0 top-1/2 h-px bg-black/25" /><span className="absolute inset-y-0 left-1/2 w-px bg-black/25" />
            <span className="absolute inset-[7px] rounded-[3px] border border-black/25" />
          </span>
          <span className="rounded-lg bg-white px-2.5 py-1.5" title="Stripe">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/logos/stripe.svg" alt="Stripe" className="h-[18px] w-auto" />
          </span>
        </div>
        <div className="absolute inset-x-4 bottom-4">
          <p className="font-mono text-[17px] tracking-[0.04em]" title="Connected Stripe account">{maskAccount(gateway.stripeAccountId)}</p>
          <p className="mt-1 text-[13px] text-white/70">{mode === 'live' ? 'Live mode' : mode === 'test' ? 'Test mode' : 'Mode unknown'}</p>
        </div>
      </div>

      <ul className="mt-4 flex flex-wrap gap-2">
        {chips.map(([label, ok]) => (
          <li key={label}>
            <Badge tone={ok ? 'success' : 'warning'}>
              {ok ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
              {label}{ok ? '' : ' · Missing'}
            </Badge>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-2 text-[14px] text-site-ink2"><span className="h-2.5 w-2.5 rounded-full bg-[#4CB26E]" />{statusLine}</p>
      {webhookUrl !== undefined && <WebhookUrl url={webhookUrl} />}
      <Button variant="glass" onClick={onEdit} className="mt-4 w-full">Edit credentials</Button>
      {onDisconnect && (
        <Button variant="ghost" onClick={onDisconnect} loading={disconnecting} className="mt-2 w-full text-red-600 hover:bg-red-50 hover:text-red-700">Disconnect</Button>
      )}
    </>
  );
}

function NotConnected({ onEdit }: { onEdit: () => void }) {
  return (
    <div className="mt-4 flex h-[160px] flex-col items-center justify-center gap-3 rounded-[14px] border-2 border-dashed border-site-ink/20 text-center">
      <p className="text-[15px] font-medium text-site-ink2">Not connected</p>
      <Button onClick={onEdit}>Connect Stripe</Button>
    </div>
  );
}
