// The inbox's types.
import type { Attachment, ChannelKind, Conversation, Message, SourceKind } from '@/lib/types';

export type InboxTab = 'conversations' | 'scheduled' | 'quick-replies' | 'links' | 'broadcasts';
export type InboxView = 'all' | 'unread' | 'needs-reply' | 'starred' | 'escalated';
export type StatusFilter = 'open' | 'snoozed' | 'closed';
/** A list's first load. A later re-read that fails keeps what is on screen. */
export type LoadState = 'loading' | 'ready' | 'error';

/** What the address holds: `?tab=&view=&channel=&status=&q=&conversationId=` (defaults are left out). */
export interface InboxParams {
  tab: InboxTab;
  view: InboxView;
  /** '' = all channels. */
  channel: ChannelKind | '';
  status: StatusFilter;
  q: string;
  conversationId: string;
}

// The two fields below aren't in the API yet (BACKEND-NEEDS.md). Without them a preview reads "You: …" for anything sent, and
// a group preview shows as the API wrote it.
export interface InboxConversation extends Conversation {
  lastMessageSourceKind?: SourceKind;
  lastMessageSenderName?: string;
}
/** `size` is also proposed: the file chip shows it when the API sends it. */
export type InboxAttachment = Attachment & { size?: number };

/** A message on screen. `local` marks one this browser is still sending, or couldn't send. */
export type ThreadMessage = Message & { local?: 'sending' | 'failed' };

export interface Teammate { id: string; email: string; role: string; username?: string; firstName?: string; lastName?: string; active?: boolean }

export interface SSEEvent {
  kind: 'message.received' | 'message.sent' | 'message.status_updated' | 'conversation.updated';
  studioId: string;
  conversationId: string;
  messageId?: string;
}

export interface Template {
  id: string;
  name: string;
  body: string;
  channelKinds: string[];
  attachments?: Attachment[];
  createdAt: string;
}

export interface TriggerLink {
  id: string;
  name: string;
  url: string;
  clicks: number;
  createdAt: string;
  /** The public click-tracking address, if the API sends one (proposed; see trackedLinkUrl). */
  trackedUrl?: string;
}

export interface PendingJob {
  id: number;
  studioId: string;
  conversationId: string;
  contactDisplayName: string;
  contactValue: string;
  channelKind: ChannelKind;
  body: string;
  attachments?: Attachment[];
  scheduledFor: string;
  attempts: number;
  status: string;
  lastError?: string;
}
