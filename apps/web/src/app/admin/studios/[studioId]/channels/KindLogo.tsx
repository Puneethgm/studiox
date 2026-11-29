import { Mail, MessageCircle } from 'lucide-react';
import { BrandLogo } from '@/components/site/BrandLogo';
import { ChannelIcon, type ChannelName } from '@/components/site/ChannelIcon';
import type { ChannelKind } from '@/lib/types';

const BRAND: Partial<Record<ChannelKind, ChannelName>> = {
  whatsapp_web: 'WhatsApp',
  whatsapp_meta: 'WhatsApp',
  instagram_meta: 'Instagram',
  messenger_meta: 'Messenger',
  sms: 'Twilio',
  x_dm: 'X',
  telegram: 'Telegram',
  telegram_mtproto: 'Telegram',
};

/** The official logo for a kind. Google Ads has its own file; Email and LINE have no brand asset in
 * public/assets/logos/ yet, so they get a plain outline icon instead (LINE tinted with its brand green). */
export function KindLogo({ kind, size = 16 }: { kind: ChannelKind; size?: number }) {
  if (kind === 'google_ads') return <BrandLogo name="Google Ads" size={size} />;
  if (kind === 'email_smtp') return <Mail aria-hidden="true" width={size} height={size} strokeWidth={1.75} className="shrink-0 text-site-ink2" />;
  if (kind === 'line') return <MessageCircle aria-hidden="true" width={size} height={size} strokeWidth={1.75} className="shrink-0" style={{ color: '#06C755' }} />;
  return <ChannelIcon channel={BRAND[kind]!} size={size} />;
}
