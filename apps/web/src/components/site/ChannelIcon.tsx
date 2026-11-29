// Official channel logos for the product illustrations (nominative use: shows which networks the inbox connects).
// The files and their sources live behind BrandLogo (public/assets/logos/). Don't recolour or redraw them.
import { BrandLogo, type BrandName } from './BrandLogo';

export type ChannelName = Extract<BrandName, 'Instagram' | 'Facebook' | 'TikTok' | 'WhatsApp' | 'Messenger' | 'Telegram' | 'Twilio' | 'X'>;

// Transparent by default so the logo sits cleanly on tinted tiles; pass `bg-white` where it overlaps a photo (avatar badges).
export function ChannelIcon({ channel, size = 16, className = '' }: { channel: ChannelName; size?: number; className?: string }) {
  return <BrandLogo name={channel} size={size} className={className} />;
}
