'use client';

import { useState, type ReactNode } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Clock, Plug, CheckCircle2, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Tabs, type TabItem } from '@/components/ui/Tabs';
import type { ChannelAccount, ChannelKind, Studio } from '@/lib/types';
import { ChannelList } from './ChannelList';
import { KindLogo } from './KindLogo';
import { ConnectWhatsApp } from './ConnectWhatsApp';
import { ConnectWhatsAppWeb } from './ConnectWhatsAppWeb';
import { ConnectMetaChannel } from './ConnectMetaChannel';
import { ConnectGoogleAds } from './ConnectGoogleAds';
import { ConnectTwilio } from './ConnectTwilio';
import { ConnectX } from './ConnectX';
import { ConnectLine } from './ConnectLine';
import { ConnectTelegram } from './ConnectTelegram';
import { ConnectTelegramWeb } from './ConnectTelegramWeb';
import { ConnectEmailSMTP } from './ConnectEmailSMTP';

interface TabDef {
  kind: ChannelKind;
  label: string;
  brand: string; // brand color for the tab pill
  status: 'available' | 'coming_soon';
  comingSoonNote?: ReactNode;
}

const TABS: TabDef[] = [
  {
    kind: 'whatsapp_web',
    label: 'WhatsApp (QR)',
    brand: '#128C7E',
    status: 'available',
  },
  {
    kind: 'instagram_meta',
    label: 'Instagram DMs',
    brand: '#E1306C',
    status: 'available',
  },
  {
    kind: 'messenger_meta',
    label: 'Facebook Messenger',
    brand: '#0084FF',
    status: 'available',
  },
  {
    kind: 'google_ads',
    label: 'Google Ads',
    brand: '#4285F4',
    status: 'available',
  },
  {
    kind: 'sms',
    label: 'Twilio SMS',
    brand: '#F22F46',
    status: 'available',
  },
  {
    kind: 'x_dm',
    label: 'X (Twitter) DMs',
    brand: '#000000',
    status: 'available',
  },
  {
    kind: 'whatsapp_meta',
    label: 'WhatsApp (Meta)',
    brand: '#25D366',
    status: 'available',
  },
  {
    kind: 'telegram_mtproto',
    label: 'Telegram (QR)',
    brand: '#26A5E4',
    status: 'available',
  },
  {
    kind: 'telegram',
    label: 'Telegram (Bot)',
    brand: '#26A5E4',
    status: 'available',
  },
  {
    kind: 'email_smtp',
    label: 'Email (SMTP)',
    brand: '#EA4335',
    status: 'available',
  },
  {
    kind: 'line',
    label: 'LINE',
    brand: '#06C755',
    status: 'available',
  },
];

export function ChannelTabs({
  studioId,
  channels,
  studio,
}: {
  studioId: string;
  channels: ChannelAccount[];
  studio: Studio;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const VALID_KINDS = TABS.map((t) => t.kind);
  const initialActive = (VALID_KINDS.includes(searchParams.get('channel') as ChannelKind)
    ? searchParams.get('channel')
    : 'whatsapp_web') as ChannelKind;

  const [active, setActive] = useState<ChannelKind>(initialActive);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const handleSetActive = (kind: ChannelKind) => {
    setActive(kind);
    const p = new URLSearchParams(searchParams.toString());
    p.set('channel', kind);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  };

  const activeTab = TABS.find((t) => t.kind === active)!;
  const channelsForTab = channels.filter((c) => c.kind === active);

  const tabItems: TabItem<ChannelKind>[] = TABS.map((t) => {
    const connectedCount = channels.filter((c) => c.kind === t.kind).length;
    return {
      key: t.kind,
      label: t.status === 'coming_soon' ? `${t.label} · Soon` : t.label,
      icon: <KindLogo kind={t.kind} size={14} />,
      count: connectedCount > 0 ? connectedCount : undefined,
    };
  });

  return (
    <div className="space-y-6">
      <Tabs
        items={tabItems}
        value={active}
        onChange={handleSetActive}
        variant="plain"
        wrap
        label="Channel"
      />

      {/* Tab content */}
      {active === 'google_ads' ? (
        <ConnectGoogleAds studio={studio} channels={channels.filter(c => c.kind === 'google_ads')} showToast={showToast} />
      ) : activeTab.status === 'available' ? (
        <AvailablePanel
          studioId={studioId}
          channels={channelsForTab}
          kind={activeTab.kind}
          label={activeTab.label}
          showToast={showToast}
        />
      ) : (
        <ComingSoonPanel tab={activeTab} />
      )}

      {/* Custom Floating Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 p-4 rounded-2xl border border-emerald-500/30 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-xl shadow-2xl flex items-center gap-3 animate-in slide-in-from-bottom-5 fade-in duration-300 min-w-[320px]">
          <div className="h-8 w-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="flex-1 text-left">
            <p className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100">Success</p>
            <p className="text-[10px] text-zinc-550 dark:text-zinc-400 font-semibold mt-0.5">{toast.message}</p>
          </div>
          <button 
            onClick={() => setToast(null)} 
            className="text-zinc-400 hover:text-zinc-650 dark:hover:text-white p-1 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function AvailablePanel({
  studioId,
  channels,
  kind,
  label,
  showToast,
}: {
  studioId: string;
  channels: ChannelAccount[];
  kind: ChannelKind;
  label: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [connectOpen, setConnectOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[color:var(--text-secondary,#6b6862)]">
          {channels.length === 0
            ? `No ${label} accounts connected yet.`
            : `${channels.length} ${label} account${channels.length === 1 ? '' : 's'} connected.`}
        </p>
        <Button size="sm" leftIcon={<Plug className="h-4 w-4" />} onClick={() => setConnectOpen(true)}>
          Connect {label}
        </Button>
      </div>

      {channels.length === 0 ? (
        <Card>
          <div className="py-8 text-center">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              <Plug className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No {label} accounts connected yet
            </p>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
              Connect your {label} account to start receiving messages and collect leads directly into this studio.
            </p>
          </div>
        </Card>
      ) : (
        <ChannelList studioId={studioId} channels={channels} showToast={showToast} />
      )}

      <Sheet open={connectOpen} onClose={() => setConnectOpen(false)} title={`Connect ${label}`}>
        {kind === 'whatsapp_meta' ? (
          <ConnectWhatsApp studioId={studioId} showToast={showToast} />
        ) : kind === 'whatsapp_web' ? (
          <ConnectWhatsAppWeb studioId={studioId} showToast={showToast} />
        ) : kind === 'sms' ? (
          <ConnectTwilio studioId={studioId} showToast={showToast} />
        ) : kind === 'x_dm' ? (
          <ConnectX studioId={studioId} onSuccess={() => setConnectOpen(false)} showToast={showToast} />
        ) : kind === 'telegram' ? (
          <ConnectTelegram studioId={studioId} showToast={showToast} />
        ) : kind === 'telegram_mtproto' ? (
          <ConnectTelegramWeb studioId={studioId} connected={channels.length > 0} showToast={showToast} />
        ) : kind === 'email_smtp' ? (
          <ConnectEmailSMTP studioId={studioId} showToast={showToast} />
        ) : kind === 'line' ? (
          <ConnectLine studioId={studioId} showToast={showToast} />
        ) : (
          <ConnectMetaChannel studioId={studioId} kind={kind} showToast={showToast} />
        )}
      </Sheet>
    </div>
  );
}

function ComingSoonPanel({ tab }: { tab: TabDef }) {
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Card>
          <div className="flex items-start gap-4 py-2">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white shadow-sm"
              style={{ background: tab.brand }}
            >
              <Clock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {tab.label} — coming next
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {tab.comingSoonNote}
              </p>
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Once this channel is wired, conversations will appear in the
                same Inbox alongside your WhatsApp threads — same identity
                stitching, same composer, same automation hooks.
              </p>
            </div>
          </div>
        </Card>
      </div>

      <div>
        <Card title="What you can do today">
          <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
            <li className="flex gap-2">
              <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>Connect WhatsApp now to start collecting leads</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>Use the campaign share link in your Instagram/FB bio — submissions land in Leads regardless</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>Subscribe in your launch checklist — we&rsquo;ll email when this channel ships</span>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
