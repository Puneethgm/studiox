// What the Channels page knows about each kind: one name everywhere (tile, row, tab, toast) and the status wording.
// Ported from web-developer-handoff's kinds.ts, extended with `line` (not in the handoff's set — apps/web has real,
// in-progress LINE channel support that must not be dropped by this port).
import type { ChannelKind, ChannelStatus } from '@/lib/types';

export const KIND_NAME: Record<ChannelKind, string> = {
  whatsapp_web: 'WhatsApp',
  whatsapp_meta: 'WhatsApp',
  instagram_meta: 'Instagram',
  messenger_meta: 'Messenger',
  sms: 'SMS (Twilio)',
  x_dm: 'X',
  telegram: 'Telegram',
  telegram_mtproto: 'Telegram',
  email_smtp: 'Email',
  google_ads: 'Google Ads',
  line: 'LINE',
};

/** The grey line under the name where one name covers two ways to connect. */
export const KIND_TYPE: Partial<Record<ChannelKind, string>> = {
  whatsapp_web: 'QR code',
  whatsapp_meta: 'Business API',
  telegram_mtproto: 'QR code',
  telegram: 'Bot',
  email_smtp: 'Outgoing only',
};

export const STATUS_LABEL: Record<ChannelStatus, string> = {
  active: 'Connected',
  paused: 'Paused',
  error: 'Needs attention',
  disconnected: 'Disconnected',
};

/** The one-line description, shown as the status pill's tooltip only. */
export const STATUS_HELP: Record<ChannelStatus, string> = {
  active: 'Ready to send and receive messages.',
  paused: 'Paused. No messages go in or out.',
  error: 'This channel needs attention. See the reason below.',
  disconnected: 'Disconnected. Reconnect to resume messaging.',
};
