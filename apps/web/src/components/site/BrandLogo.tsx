// The one place for third-party brand logos (nominative use: shows which networks and services the product connects).
// Files live in public/assets/logos/ (sourced from logo.wine or the brands themselves).
// Don't recolour or redraw them. Transparent by default; pass `bg-white` where one overlaps a photo.
export type BrandName =
  | 'WhatsApp' | 'Instagram' | 'Facebook' | 'TikTok' | 'Messenger' | 'Telegram' | 'Twilio' | 'X'
  | 'Claude' | 'Groq' | 'Mistral' | 'Google Ads' | 'Google Sheets';

const FILE: Record<BrandName, string> = {
  WhatsApp: 'whatsapp.svg',
  Instagram: 'instagram.svg',
  Facebook: 'facebook.svg',
  TikTok: 'tiktok.svg',
  Messenger: 'messenger.svg',
  Telegram: 'telegram.svg',
  Twilio: 'twilio.svg',
  X: 'x.svg',
  Claude: 'claude.webp',
  Groq: 'groq.webp',
  Mistral: 'mistral.webp',
  'Google Ads': 'google-ads.webp',
  'Google Sheets': 'google-sheets.webp',
};

// App-icon style logos (a coloured square tile): round their corners like an app icon.
const TILE = new Set<BrandName>(['Claude', 'Groq']);

export function BrandLogo({ name, size = 16, className = '' }: { name: BrandName; size?: number; className?: string }) {
  return (
    <img
      src={`/assets/logos/${FILE[name]}`}
      alt={name}
      width={size}
      height={size}
      className={`shrink-0 object-contain ${TILE.has(name) ? 'rounded-[22%]' : ''} ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
