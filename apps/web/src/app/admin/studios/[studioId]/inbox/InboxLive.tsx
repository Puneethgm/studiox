'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import {
  Check,
  MessagesSquare,
  Send,
  Sparkles,
  Link as LinkIcon,
  Plus,
  Trash2,
  Clock,
  Play,
  FileText,
  X,
  Paperclip,
  Image as ImageIcon,
  RotateCw,
  Loader2,
  Pencil,
  Calendar,
  Star,
  Inbox,
  Mail,
  Video,
  Tag,
  Archive,
  ListFilter,
  ArrowUpDown,
  Phone,
  Bot,
  ChevronLeft,
  AlertTriangle,
  UserCheck,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { brandInitials } from '@/lib/color';
import { ApiError, api, readCSRFCookie } from '@/lib/api';
import { formatTime, relativeTime, formatChatListTimestamp, formatDayDivider, dayKey } from '@/lib/datetime';
import type {
  ChannelKind,
  Conversation,
  Direction,
  Message,
  SourceKind,
  Attachment,
  Studio,
  Lead,
} from '@/lib/types';
import { ContactDetailsPanel } from './ContactDetailsPanel';
import { BroadcastsPanel } from './BroadcastsPanel';
import { HeaderActions, HeaderActionsCenter } from '@/components/HeaderActions';
import { jobFailureReason } from '@/lib/jobFailureReason';
import { useTheme } from '@/components/ThemeProvider';

// Strip @c.us / @lid / @s.whatsapp.net suffixes from WA chat IDs for display
function displayContact(value: string): string {
  return value ? value.replace(/@[^@]+$/, '') : value;
}

function getLeadStatusStyles(status: string, active: boolean): string {
  if (active) {
    return 'bg-white/20 text-white';
  }
  switch (status) {
    case 'new':
      return 'bg-blue-500/15 text-blue-600 dark:bg-blue-500/25 dark:text-blue-400';
    case 'contacted':
      return 'bg-violet-500/15 text-violet-600 dark:bg-violet-500/25 dark:text-violet-400';
    case 'trial_booked':
      return 'bg-emerald-500/15 text-emerald-600 dark:bg-emerald-500/25 dark:text-emerald-400';
    case 'member':
      return 'bg-amber-500/15 text-amber-600 dark:bg-amber-500/25 dark:text-amber-400';
    case 'dropped':
      return 'bg-rose-500/15 text-rose-600 dark:bg-rose-500/25 dark:text-rose-400';
    case 'paused':
      return 'bg-zinc-500/15 text-zinc-600 dark:bg-zinc-500/25 dark:text-zinc-400';
    default:
      return 'bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-400';
  }
}

function getLeadStatusLabel(status: string): string {
  switch (status) {
    case 'new': return 'New';
    case 'contacted': return 'Connected';
    case 'trial_booked': return 'Trial';
    case 'member': return 'Member';
    case 'dropped': return 'Dropped';
    case 'paused': return 'Paused';
    default: return status;
  }
}


const CHANNEL_BADGE: Record<ChannelKind, { label: string; color: string }> = {
  whatsapp_meta:  { label: 'WhatsApp (Cloud)',  color: '#25D366' },
  whatsapp_web:   { label: 'WhatsApp (QR)',     color: '#128C7E' },
  instagram_meta: { label: 'Instagram',         color: '#E1306C' },
  messenger_meta: { label: 'Messenger',         color: '#0084FF' },
  x_dm:           { label: 'X / Twitter',       color: '#000000' },
  sms:            { label: 'SMS',               color: '#3b82f6' },
  google_ads:     { label: 'Google Ads',        color: '#4285F4' },
  telegram:       { label: 'Telegram (Bot)',    color: '#26A5E4' },
  telegram_mtproto: { label: 'Telegram',        color: '#26A5E4' },
  email_smtp:       { label: 'Email',           color: '#EA4335' },
};

interface SSEEvent {
  kind: 'message.received' | 'message.sent' | 'message.status_updated' | 'conversation.updated';
  studioId: string;
  conversationId: string;
  messageId?: string;
}

interface Template {
  id: string;
  name: string;
  body: string;
  channelKinds: string[];
  attachments?: Attachment[];
  createdAt: string;
}

interface TriggerLink {
  id: string;
  name: string;
  url: string;
  clicks: number;
  createdAt: string;
}

interface PendingJob {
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

type InboxTab = 'conversations' | 'escalation' | 'automated_messages' | 'snippets' | 'trigger_links';

export function InboxLive({
  studioId,
  initialConversations,
  studio,
  initialUnresponded = false,
}: {
  studioId: string;
  initialConversations: Conversation[];
  studio?: Studio;
  initialUnresponded?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [mounted, setMounted] = useState(false);
  const { isGlass } = useTheme();
  // Glass mode's chrome bars use a solid accent-tinted color (like the
  // global Topbar does), not translucency — a translucent tint here let the
  // page's mesh background (radial gradients anchored at specific corners,
  // not uniform) bleed through unevenly and read as a washed-out white
  // instead of matching the Topbar's solid peach/accent tint directly above.
  const glassBarStyle = isGlass
    ? { background: 'color-mix(in srgb, var(--accent, #7c3aed) 14%, var(--bg-card))' }
    : undefined;
  const glassPanelStyle = isGlass
    ? { background: 'color-mix(in srgb, var(--accent, #7c3aed) 7%, var(--bg-card))' }
    : undefined;

  const VALID_TABS: InboxTab[] = ['conversations', 'escalation', 'automated_messages', 'snippets', 'trigger_links'];
  const VALID_CHANNELS: ChannelKind[] = ['whatsapp_web', 'whatsapp_meta', 'instagram_meta', 'messenger_meta', 'sms', 'telegram', 'telegram_mtproto'];

  const initialTab = (VALID_TABS.includes(searchParams.get('tab') as InboxTab) ? searchParams.get('tab') : 'conversations') as InboxTab;
  const initialChannel = (VALID_CHANNELS.includes(searchParams.get('channel') as ChannelKind) ? searchParams.get('channel') : 'whatsapp_web') as ChannelKind;
  // Deep-link support for the escalation alert email's "Open in Inbox" link
  // (?tab=escalation&conversationId=...) — read once at mount so the chat
  // pane opens directly on that conversation instead of the first one.
  const initialConversationId = searchParams.get('conversationId') || null;

  const [currentTab, _setCurrentTab] = useState<InboxTab>(initialTab);
  const setCurrentTab = useCallback((tab: InboxTab) => {
    currentTabRef.current = tab;
    _setCurrentTab(tab);
    const p = new URLSearchParams(searchParams.toString());
    p.set('tab', tab);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  }, [pathname, router, searchParams]);
  // Scrolls the top pill bar to its end when Manual Actions opens, so its
  // Scheduled Messages/Broadcasts sub-tabs are immediately visible instead
  // of requiring the user to manually scroll the bar to find them.
  const inboxTabScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (currentTab === 'automated_messages') {
      inboxTabScrollRef.current?.scrollTo({ left: inboxTabScrollRef.current.scrollWidth, behavior: 'smooth' });
    }
  }, [currentTab]);

  const [activeChannel, setActiveChannel] = useState<ChannelKind>(initialChannel);
  const [unrespondedOnly, setUnrespondedOnly] = useState(initialUnresponded);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [escalatedConversations, setEscalatedConversations] = useState<Conversation[]>([]);
  const [inboxTab, setInboxTab] = useState<'all' | 'unread' | 'recents' | 'starred'>('all');
  // refreshConversations only ever fetches page 1 (limit=50) and the list
  // UI had no way to ask for more, so a studio with more conversations than
  // that (e.g. 424 after a full WhatsApp history backfill) could never show
  // the rest no matter how far the sidebar was scrolled. rawConversationsRef
  // tracks the full server-returned set across pages (before the inboxTab
  // client-side filters below are applied), so loadMoreConversations knows
  // the correct offset and can append without re-fetching page 1.
  const rawConversationsRef = useRef<Conversation[]>([]);
  const [conversationsTotal, setConversationsTotal] = useState(0);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);

  // Starred is a shared, studio-wide flag stored on the conversation row in
  // Postgres (conversations.is_starred) — not per-browser localStorage. That
  // way it survives cache clears and every staff member on the studio sees
  // the same starred state instead of each person tracking their own.
  const setConversationStarred = useCallback((id: string, starred: boolean) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, isStarred: starred } : c)));
    setEscalatedConversations((prev) => prev.map((c) => (c.id === id ? { ...c, isStarred: starred } : c)));
  }, []);

  const toggleStar = useCallback((e: React.MouseEvent, id: string, currentlyStarred: boolean) => {
    e.stopPropagation();
    const next = !currentlyStarred;
    setConversationStarred(id, next);
    api(`/api/v1/studios/${studioId}/messaging/conversations/${id}/star`, {
      method: 'POST',
      json: { starred: next },
    }).catch((err) => {
      console.error('Failed to save starred conversation', err);
      setConversationStarred(id, currentlyStarred);
    });
  }, [studioId, setConversationStarred]);
  const [selectedId, _setSelectedId] = useState<string | null>(initialConversationId);
  // Defaults closed so it doesn't pop open full-screen on mobile; desktop
  // opens it automatically once mounted, since there it's a static sidebar.
  const [showDetailsPanel, setShowDetailsPanel] = useState(false);
  // Mobile-only: false = show the conversation list, true = show the open
  // chat full-screen with a back button. Irrelevant at sm and above, where
  // list and chat show side by side regardless. Starts open when a deep
  // link named a specific conversation (the escalation email link).
  const [mobileChatOpen, setMobileChatOpen] = useState(Boolean(initialConversationId));
  const [users, setUsers] = useState<{ id: string; email: string; role: string }[]>([]);
  const [selectedConvIds, setSelectedConvIds] = useState<string[]>([]);
  // Per-row checkboxes only show once the user double-clicks a
  // conversation to enter bulk-select mode — not rendered on every row by
  // default, which was cluttering the whole list for an action most
  // visits never use.
  const [selectionMode, setSelectionMode] = useState(false);
  useEffect(() => {
    if (selectedConvIds.length === 0) setSelectionMode(false);
  }, [selectedConvIds]);
  const [globalAI, setGlobalAI] = useState(false);
  const [globalAISaving, setGlobalAISaving] = useState(false);

  // The existing "AI AUTO-REPLY" toggle does double duty: it still bulk
  // enables/disables AI on every currently-loaded conversation (original
  // behavior), and now also drives "continue AI after greeting" for future
  // leads imported from the studio's external Google Sheet — ON keeps the
  // AI replying normally after the initial greeting (default); OFF sends
  // only that first greeting and leaves the rest for manual follow-up.
  const [sheetSettingsRaw, setSheetSettingsRaw] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!studioId) return;
    api<Record<string, unknown>>(`/api/v1/studios/${studioId}/leads/external-sheet-settings`)
      .then((res) => {
        setSheetSettingsRaw(res);
        setGlobalAI((res.continueAiAfterGreeting as boolean | undefined) ?? true);
      })
      .catch((err) => console.error('Failed to load external sheet settings:', err));
  }, [studioId]);

  useEffect(() => {
    if (!studioId) return;
    api<{ users: { id: string; email: string; role: string }[] }>(`/api/v1/studios/${studioId}/users`)
      .then((res) => setUsers(res.users))
      .catch((err) => console.error('Failed to load studio users:', err));
  }, [studioId]);

  const handleLeadUpdated = useCallback((updatedLead: Lead) => {
    setConversations((prev) =>
      prev.map((c) => {
        if (c.leadId === updatedLead.id) {
          return {
            ...c,
            leadStatus: updatedLead.status,
            assignedTo: updatedLead.assignedTo,
          };
        }
        return c;
      })
    );
  }, []);

  const handleAssigneeChange = useCallback(async (newAssignee: string) => {
    if (!selectedId) return;
    const currentConv = conversations.find(c => c.id === selectedId);
    if (!currentConv || !currentConv.leadId) return;
    const leadId = currentConv.leadId;
    
    // Optimistic update
    setConversations((prev) =>
      prev.map((c) => {
        if (c.leadId === leadId) {
          return {
            ...c,
            assignedTo: newAssignee,
          };
        }
        return c;
      })
    );

    try {
      await api(`/api/v1/studios/${studioId}/leads/${leadId}`, {
        method: 'PATCH',
        json: { assignedTo: newAssignee },
      });
    } catch (err) {
      console.error('Failed to assign conversation owner:', err);
    }
  }, [selectedId, conversations, studioId]);

  const setSelectedId = useCallback((id: string | null) => {
    selectedIdRef.current = id;
    _setSelectedId(id);
    // Desktop re-opens the details sidebar on every selection change; on
    // mobile it stays closed until the contact header is explicitly tapped.
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches) {
      setShowDetailsPanel(true);
    }
    if (id) {
      setMobileChatOpen(true);
    }
  }, []);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  // refreshMessages only ever fetched the most recent 200 with no way to
  // see further back — a long-running conversation (e.g. 220+ messages
  // after a full WhatsApp history backfill) permanently lost its oldest
  // messages with no path to view them. hasMoreMessages/loadingMoreMessages
  // back a "load earlier" scroll-up at the top of the thread.
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingMoreMessages, setLoadingMoreMessages] = useState(false);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [newReceiverValue, setNewReceiverValue] = useState('');
  // newReceiverValue doubles as the search box, but searching only against
  // whatever page of conversations happened to already be loaded client-side
  // meant a contact further down the list (beyond the loaded page) could
  // never be found by typing their name/number. Debounce it and run the
  // actual match in the database instead (see conversationsListURL's
  // `search` param), so it finds any matching contact regardless of
  // scroll/pagination state.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(newReceiverValue.trim()), 300);
    return () => clearTimeout(t);
  }, [newReceiverValue]);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [authError, setAuthError] = useState(false);
  const messagesEndRef = useRef<HTMLLIElement>(null);
  const selectedIdRef = useRef<string | null>(initialConversationId);
  const currentTabRef = useRef<InboxTab>(initialTab);

  // templates, links, jobs state
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [triggerLinks, setTriggerLinks] = useState<TriggerLink[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [jobs, setJobs] = useState<PendingJob[]>([]);
  const [retryingAllBlocked, setRetryingAllBlocked] = useState(false);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [tabVisibleJobsCount, setTabVisibleJobsCount] = useState(5);
  const [tabVisibleTemplatesCount, setTabVisibleTemplatesCount] = useState(5);
  const [tabVisibleLinksCount, setTabVisibleLinksCount] = useState(5);

  // Template Form State
  const [newTplName, setNewTplName] = useState('');
  const [newTplBody, setNewTplBody] = useState('');
  const [newTplChannels, setNewTplChannels] = useState<string[]>(['whatsapp_meta']);
  const [newTplMediaUrl, setNewTplMediaUrl] = useState('');
  const [newTplMediaType, setNewTplMediaType] = useState<'image'|'video'|'document'>('image');
  const [newTplFileName, setNewTplFileName] = useState('');
  const [uploadingTplMedia, setUploadingTplMedia] = useState(false);
  const tplFileInputRef = useRef<HTMLInputElement>(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);

  // Trigger Link Form State
  const [newLinkName, setNewLinkName] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);

  // Manual Actions inner tab — "Scheduled" is the existing per-conversation
  // job scheduler below; "Broadcasts" is the bulk contact-upload + scheduled
  // campaign feature (BroadcastsPanel.tsx).
  const [manualActionsSubTab, setManualActionsSubTab] = useState<'scheduled' | 'broadcasts'>('scheduled');

  // Automated Messages Form State
  const [newJobConvId, setNewJobConvId] = useState('');
  const [selectedJobConvIds, setSelectedJobConvIds] = useState<string[]>([]);
  const [searchRecipientQuery, setSearchRecipientQuery] = useState('');
  const [schedulingInProgress, setSchedulingInProgress] = useState(false);
  const [newJobBody, setNewJobBody] = useState('');
  const [newJobSchedTime, setNewJobSchedTime] = useState('');
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [newJobMediaUrl, setNewJobMediaUrl] = useState('');
  const [newJobMediaType, setNewJobMediaType] = useState<'image'|'video'|'document'>('image');
  const [newJobFileName, setNewJobFileName] = useState('');
  // Leads without a conversation yet — merged into the recipients list below
  // so a scheduled message can be sent to a lead that's never been messaged,
  // not only to contacts that already have a chat thread.
  const [leadsWithoutConversation, setLeadsWithoutConversation] = useState<Lead[]>([]);
  const [uploadingJobMedia, setUploadingJobMedia] = useState(false);
  const jobFileInputRef = useRef<HTMLInputElement>(null);

  // Compose Area Attachments & Popovers
  const [attachedMediaUrl, setAttachedMediaUrl] = useState('');
  const [attachedMediaType, setAttachedMediaType] = useState<'image'|'video'|'document'>('image');
  const [attachedFileName, setAttachedFileName] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showTemplatesPopover, setShowTemplatesPopover] = useState(false);
  const [showLinksPopover, setShowLinksPopover] = useState(false);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const [templateSearchQuery, setTemplateSearchQuery] = useState('');
  const [linkSearchQuery, setLinkSearchQuery] = useState('');
  const [visibleTemplatesCount, setVisibleTemplatesCount] = useState(4);
  const [visibleLinksCount, setVisibleLinksCount] = useState(4);

  const handleAuthError = useCallback(() => {
    setAuthError(true);
    router.replace('/login');
  }, [router]);

  useEffect(() => {
    setMounted(true);
    // Desktop shows the details panel by default (static sidebar there);
    // mobile stays closed until the contact header is tapped.
    if (window.matchMedia('(min-width: 1024px)').matches) {
      setShowDetailsPanel(true);
    }
  }, []);

  useEffect(() => {
    if (mounted) {
      let filtered = initialConversations;

      // Awaiting Reply intentionally searches across all channels; otherwise
      // scope to the active channel tab.
      if (!unrespondedOnly) {
        filtered = filtered.filter(c => c.channelKind === activeChannel);
      }

      // Filter by inbox tab
      if (inboxTab === 'unread') {
        filtered = filtered.filter(c => c.unreadCount > 0);
      } else if (inboxTab === 'recents') {
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        filtered = filtered.filter(c => new Date(c.lastMessageAt) >= sevenDaysAgo);
      } else if (inboxTab === 'starred') {
        filtered = filtered.filter(c => c.isStarred);
      }

      // Filter by awaiting reply (if checked)
      if (unrespondedOnly) {
        filtered = filtered.filter(c => c.status === 'open' && c.lastMessageDirection === 'inbound');
      }

      setConversations(filtered);
    }
  }, [mounted, initialConversations, activeChannel, unrespondedOnly, inboxTab]);

  // No auto-selecting the first conversation on load anymore — the
  // "Select a Conversation" empty state (below, in the main pane) shows
  // until the user actually clicks one, and Contact Details only renders
  // once `selected` is set from that click (see `{selected && ... && (
  // <ContactDetailsPanel ... />)}`). `initialConversationId` from the URL
  // (e.g. a deep link) still pre-selects one via useState's initializer.

  useEffect(() => {
    setTabVisibleJobsCount(5);
    setTabVisibleTemplatesCount(5);
    setTabVisibleLinksCount(5);
  }, [currentTab]);

  const selected = conversations.find((c) => c.id === selectedId) || escalatedConversations.find((c) => c.id === selectedId);
  // The Escalation tab reuses this same two-pane layout, just backed by the
  // escalated-only list instead of the regular inbox list.
  const activeListConversations = currentTab === 'escalation' ? escalatedConversations : conversations;

  const applyInboxTabFilter = useCallback((list: Conversation[]) => {
    let filtered = list;
    if (inboxTab === 'unread') {
      filtered = filtered.filter(c => c.unreadCount > 0);
    } else if (inboxTab === 'recents') {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      filtered = filtered.filter(c => new Date(c.lastMessageAt) >= sevenDaysAgo);
    } else if (inboxTab === 'starred') {
      filtered = filtered.filter(c => c.isStarred);
    }
    if (unrespondedOnly) {
      filtered = filtered.filter(c => c.status === 'open' && c.lastMessageDirection === 'inbound');
    }
    return filtered;
  }, [inboxTab, unrespondedOnly]);

  const conversationsListURL = useCallback((offset: number) => {
    let url = `/api/v1/studios/${studioId}/messaging/conversations?limit=50&offset=${offset}`;
    // Awaiting Reply intentionally searches across all channels; otherwise
    // scope to the active channel tab.
    if (!unrespondedOnly) {
      url += `&channelKind=${activeChannel}`;
    }
    url += `&status=open&escalated=false`;
    if (debouncedSearch) {
      url += `&search=${encodeURIComponent(debouncedSearch)}`;
    }
    return url;
  }, [studioId, unrespondedOnly, activeChannel, debouncedSearch]);

  const refreshConversations = useCallback(async () => {
    try {
      const res = await api<{ conversations: Conversation[]; total: number }>(
        conversationsListURL(0),
        { cache: 'no-store' },
      );
      rawConversationsRef.current = res.conversations;
      setConversationsTotal(res.total);
      setConversations(applyInboxTabFilter(res.conversations));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthError();
        return;
      }
      throw error;
    }
  }, [conversationsListURL, applyInboxTabFilter, handleAuthError]);

  const loadMoreConversations = useCallback(async () => {
    if (loadingMoreConversations || rawConversationsRef.current.length >= conversationsTotal) return;
    setLoadingMoreConversations(true);
    try {
      const res = await api<{ conversations: Conversation[]; total: number }>(
        conversationsListURL(rawConversationsRef.current.length),
        { cache: 'no-store' },
      );
      const existingIds = new Set(rawConversationsRef.current.map((c) => c.id));
      const merged = [...rawConversationsRef.current, ...res.conversations.filter((c) => !existingIds.has(c.id))];
      rawConversationsRef.current = merged;
      setConversationsTotal(res.total);
      setConversations(applyInboxTabFilter(merged));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthError();
        return;
      }
      console.error('Failed to load more conversations', error);
    } finally {
      setLoadingMoreConversations(false);
    }
  }, [loadingMoreConversations, conversationsTotal, conversationsListURL, applyInboxTabFilter, handleAuthError]);

  const handleConversationListScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 200) {
      loadMoreConversations();
    }
  }, [loadMoreConversations]);

  const refreshEscalatedConversations = useCallback(async () => {
    try {
      let url = `/api/v1/studios/${studioId}/messaging/conversations?limit=50&escalated=true`;
      if (debouncedSearch) {
        url += `&search=${encodeURIComponent(debouncedSearch)}`;
      }
      const res = await api<{ conversations: Conversation[] }>(url, { cache: 'no-store' });
      setEscalatedConversations(res.conversations);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthError();
        return;
      }
      throw error;
    }
  }, [studioId, debouncedSearch, handleAuthError]);

  const resolveEscalation = useCallback(async (conversationId: string) => {
    try {
      await api(`/api/v1/studios/${studioId}/messaging/conversations/${conversationId}/resolve-escalation`, {
        method: 'POST',
      });
      setEscalatedConversations((prev) => prev.filter((c) => c.id !== conversationId));
      refreshConversations();
    } catch (error) {
      console.error('Failed to resolve escalation', error);
    }
  }, [studioId, refreshConversations]);

  const MESSAGES_PAGE_SIZE = 200;

  const refreshMessages = useCallback(
    async (convId: string) => {
      setLoadingMessages(true);
      try {
        const res = await api<{ messages: Message[] }>(
          `/api/v1/studios/${studioId}/messaging/conversations/${convId}/messages?limit=${MESSAGES_PAGE_SIZE}`,
          { cache: 'no-store' }
        );
        setMessages(res.messages);
        // A full page back means there's likely older history past it; a
        // short page means we already have everything this conversation has.
        setHasMoreMessages(res.messages.length >= MESSAGES_PAGE_SIZE);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          handleAuthError();
          return;
        }
        throw error;
      } finally {
        setLoadingMessages(false);
      }
    },
    [studioId, handleAuthError],
  );

  const loadMoreMessages = useCallback(async () => {
    if (!selectedId || loadingMoreMessages || !hasMoreMessages || messages.length === 0) return;
    const oldest = messages[0];
    if (!oldest) return;
    setLoadingMoreMessages(true);
    const scrollEl = messagesScrollRef.current;
    const prevScrollHeight = scrollEl?.scrollHeight ?? 0;
    try {
      const res = await api<{ messages: Message[] }>(
        `/api/v1/studios/${studioId}/messaging/conversations/${selectedId}/messages?limit=${MESSAGES_PAGE_SIZE}&before=${encodeURIComponent(oldest.sentAt)}`,
        { cache: 'no-store' },
      );
      setHasMoreMessages(res.messages.length >= MESSAGES_PAGE_SIZE);
      if (res.messages.length > 0) {
        setMessages((prev) => [...res.messages, ...prev]);
        // Prepending older messages shifts everything down visually unless
        // we restore the scroll offset — otherwise the thread jumps to a
        // random position every time older history loads in.
        requestAnimationFrame(() => {
          if (scrollEl) {
            scrollEl.scrollTop += scrollEl.scrollHeight - prevScrollHeight;
          }
        });
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthError();
        return;
      }
      console.error('Failed to load earlier messages', error);
    } finally {
      setLoadingMoreMessages(false);
    }
  }, [selectedId, loadingMoreMessages, hasMoreMessages, messages, studioId, handleAuthError]);

  const handleMessagesScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    if (e.currentTarget.scrollTop < 200) {
      loadMoreMessages();
    }
  }, [loadMoreMessages]);

  const deleteMessage = useCallback(async (conversationId: string, messageId: string) => {
    try {
      await api(`/api/v1/studios/${studioId}/messaging/conversations/${conversationId}/messages/${messageId}`, {
        method: 'DELETE',
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, deletedAt: new Date().toISOString(), body: '', attachments: [] } : m)),
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthError();
        return;
      }
      console.error('Failed to delete message', error);
      alert(error instanceof ApiError ? error.message : 'Failed to delete message');
    }
  }, [studioId, handleAuthError]);

  // Fetch functions for tabs
  const fetchTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    try {
      const res = await api<{ templates: Template[] }>(`/api/v1/studios/${studioId}/messaging/templates`, { cache: 'no-store' });
      setTemplates(res.templates);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingTemplates(false);
    }
  }, [studioId]);

  const fetchTriggerLinks = useCallback(async () => {
    setLoadingLinks(true);
    try {
      const res = await api<{ triggerLinks: TriggerLink[] }>(`/api/v1/studios/${studioId}/messaging/trigger-links`, { cache: 'no-store' });
      setTriggerLinks(res.triggerLinks);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingLinks(false);
    }
  }, [studioId]);

  const fetchJobs = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const res = await api<{ jobs: PendingJob[] }>(`/api/v1/studios/${studioId}/messaging/jobs`, { cache: 'no-store' });
      setJobs(res.jobs);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingJobs(false);
    }
  }, [studioId]);

  const fetchLeadsWithoutConversation = useCallback(async () => {
    try {
      const res = await api<{ leads: Lead[] }>(
        `/api/v1/studios/${studioId}/leads?limit=200`,
        { cache: 'no-store' },
      );
      const normalize = (v: string) => (v || '').replace(/\D/g, '').slice(-10);
      const knownNumbers = new Set(conversations.map((c) => normalize(c.contactValue)));
      setLeadsWithoutConversation(
        res.leads.filter((l) => l.phone && !knownNumbers.has(normalize(l.phone))),
      );
    } catch (err) {
      console.error('Failed to load leads for recipients list:', err);
    }
  }, [studioId, conversations]);

  // Load resources based on tab
  useEffect(() => {
    if (mounted) {
      if (currentTab === 'snippets') fetchTemplates();
      if (currentTab === 'trigger_links') fetchTriggerLinks();
      if (currentTab === 'automated_messages') {
        fetchJobs();
        fetchLeadsWithoutConversation();
      }
      if (currentTab === 'conversations') {
        fetchTemplates();
        fetchTriggerLinks();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, currentTab]);

  useEffect(() => {
    if (selectedId) {
      refreshMessages(selectedId);
      api(`/api/v1/studios/${studioId}/messaging/conversations/${selectedId}/read`, {
        method: 'POST',
      }).catch((error) => {
        if (error instanceof ApiError && error.status === 401) {
          handleAuthError();
        }
      });
    } else {
      setMessages([]);
    }
  }, [selectedId, studioId, refreshMessages, handleAuthError]);

  useEffect(() => {
    const url = `/api/v1/studios/${studioId}/messaging/stream`;
    const es = new EventSource(url, { withCredentials: true });

    function onEvent(e: MessageEvent) {
      try {
        const evt: SSEEvent = JSON.parse(e.data);
        if (evt.studioId !== studioId) return;
        refreshConversations();
        refreshEscalatedConversations();
        if (evt.conversationId === selectedIdRef.current) {
          refreshMessages(evt.conversationId);
        }
        if (currentTabRef.current === 'automated_messages') {
          fetchJobs();
        }
      } catch {
        // Ignore malformed.
      }
    }
    es.addEventListener('message.received', onEvent);
    es.addEventListener('message.sent', onEvent);
    es.addEventListener('message.status_updated', onEvent);
    es.addEventListener('conversation.updated', onEvent);

    return () => {
      es.close();
    };
  }, [studioId, refreshConversations, refreshEscalatedConversations, refreshMessages, fetchJobs]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  function makeOptimisticOutboundMessage(body: string, attachments?: { type: string; url: string }[]): Message {
    const now = new Date().toISOString();
    return {
      id: `temp-${Date.now()}`,
      conversationId: selectedId ?? '',
      studioId,
      direction: 'outbound',
      sourceKind: 'studio_user',
      body,
      attachments,
      status: 'pending',
      sentAt: now,
      createdAt: now,
    };
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // reset so same file can be re-selected
    e.target.value = '';

    setUploadingMedia(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const csrfToken = readCSRFCookie();
      const res = await fetch(
        `/api/v1/studios/${studioId}/messaging/upload`,
        { method: 'POST', body: form, credentials: 'include', headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : undefined }
      );
      if (!res.ok) throw new Error('upload failed');
      const data = await res.json() as { url: string; filename: string };
      // Use a relative URL so the Next.js proxy at /uploads/* serves it
      setAttachedMediaUrl(data.url);  // e.g. "/uploads/abc.jpg"
      setAttachedFileName(data.filename || file.name);
      // Derive type
      if (file.type.startsWith('video/')) setAttachedMediaType('video');
      else if (file.type.startsWith('image/')) setAttachedMediaType('image');
      else setAttachedMediaType('document');
    } catch {
      alert('Upload failed. Please try again.');
    } finally {
      setUploadingMedia(false);
    }
  }  async function handleTplFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setUploadingTplMedia(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const csrfToken = readCSRFCookie();
      const res = await fetch(
        `/api/v1/studios/${studioId}/messaging/upload`,
        { method: 'POST', body: form, credentials: 'include', headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : undefined }
      );
      if (!res.ok) throw new Error('upload failed');
      const data = await res.json() as { url: string; filename: string };
      setNewTplMediaUrl(data.url);
      setNewTplFileName(data.filename || file.name);
      if (file.type.startsWith('video/')) setNewTplMediaType('video');
      else if (file.type.startsWith('image/')) setNewTplMediaType('image');
      else setNewTplMediaType('document');
    } catch {
      alert('Upload failed. Please try again.');
    } finally {
      setUploadingTplMedia(false);
    }
  }

  async function handleJobFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setUploadingJobMedia(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const csrfToken = readCSRFCookie();
      const res = await fetch(
        `/api/v1/studios/${studioId}/messaging/upload`,
        { method: 'POST', body: form, credentials: 'include', headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : undefined }
      );
      if (!res.ok) throw new Error('upload failed');
      const data = await res.json() as { url: string; filename: string };
      setNewJobMediaUrl(data.url);
      setNewJobFileName(data.filename || file.name);
      if (file.type.startsWith('video/')) setNewJobMediaType('video');
      else if (file.type.startsWith('image/')) setNewJobMediaType('image');
      else setNewJobMediaType('document');
    } catch {
      alert('Upload failed. Please try again.');
    } finally {
      setUploadingJobMedia(false);
    }
  }

  async function send() {
    if (!selectedId || (!draft.trim() && !attachedMediaUrl.trim())) return;
    const body = draft.trim();
    const atts = attachedMediaUrl.trim()
      ? [{ type: attachedMediaType, url: attachedMediaUrl.trim() }]
      : [];
    const optimistic = makeOptimisticOutboundMessage(body, atts);
    setSending(true);
    setMessages((current) => [...current, optimistic]);
    setDraft('');
    setAttachedMediaUrl('');
    setAttachedFileName('');
    try {
      await api(`/api/v1/studios/${studioId}/messaging/conversations/${selectedId}/messages`, {
        method: 'POST',
        json: { body, attachments: atts },
      });
      refreshConversations();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthError();
        return;
      }
      setMessages((current) => current.filter((msg) => msg.id !== optimistic.id));
      setDraft(body);
      if (atts.length > 0 && atts[0]) {
        setAttachedMediaUrl(atts[0].url || '');
      }
    } finally {
      setSending(false);
    }
  }

  function insertAvailability() {
    if (!studio?.availabilitySlots || studio.availabilitySlots.length === 0) {
      alert('No availability slots configured in studio settings. Please configure them in Settings.');
      return;
    }
    const upcoming: string[] = [];
    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
      const matchSlots = studio.availabilitySlots.filter(s => s.day === dayName);
      for (const slot of matchSlots) {
         if (!slot.times) continue;
         const dateStr = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
         for (const t of slot.times) {
           upcoming.push(`${dateStr} at ${t}`);
         }
      }
    }
    if (upcoming.length === 0) {
      alert('No availability slots found for the next 7 days.');
      return;
    }
    const text = "Please select a time slot:\n\n" + upcoming.map(s => `- ${s}`).join('\n');
    setDraft(prev => prev + (prev ? '\n\n' : '') + text);
  }

  async function createConversation() {
    if (!newReceiverValue.trim()) return;
    setCreatingConversation(true);
    try {
      const conv = await api<Conversation>(
        `/api/v1/studios/${studioId}/messaging/conversations`,
        {
          method: 'POST',
          json: {
            channelKind: activeChannel,
            contactValue: newReceiverValue.trim()
          },
        },
      );
      setNewReceiverValue('');
      setSelectedId(conv.id);
      await refreshConversations();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthError();
        return;
      }
      console.error('Failed to create conversation:', error);
    } finally {
      setCreatingConversation(false);
    }
  }

  const handleChannelSwitch = (kind: ChannelKind) => {
    setActiveChannel(kind);
    setSelectedId(null);
    setMessages([]);
    const p = new URLSearchParams(searchParams.toString());
    p.set('channel', kind);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  useEffect(() => {
    refreshConversations();
  }, [activeChannel, unrespondedOnly, refreshConversations]);

  useEffect(() => {
    refreshEscalatedConversations();
  }, [refreshEscalatedConversations]);

  // Handler calls for Templates
  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!newTplName.trim() || !newTplBody.trim()) return;
    try {
      const atts = newTplMediaUrl.trim() ? [{ type: newTplMediaType, url: newTplMediaUrl.trim() }] : [];
      if (editingTemplateId) {
        await api(`/api/v1/studios/${studioId}/messaging/templates/${editingTemplateId}`, {
          method: 'PUT',
          json: {
            name: newTplName.trim(),
            body: newTplBody.trim(),
            channelKinds: newTplChannels,
            attachments: atts,
          },
        });
        setEditingTemplateId(null);
      } else {
        await api(`/api/v1/studios/${studioId}/messaging/templates`, {
          method: 'POST',
          json: {
            name: newTplName.trim(),
            body: newTplBody.trim(),
            channelKinds: newTplChannels,
            attachments: atts,
          },
        });
      }
      setNewTplName('');
      setNewTplBody('');
      setNewTplMediaUrl('');
      setNewTplFileName('');
      fetchTemplates();
    } catch (err) {
      console.error('Failed to save template:', err);
    }
  }

  const handleConversationAIToggle = useCallback((conversationId: string, enabled: boolean) => {
    setConversations((prev) => prev.map((c) => (c.id === conversationId ? { ...c, aiEnabled: enabled } : c)));
  }, []);

  // Controls ONLY "continue AI after greeting" for future leads imported
  // from the studio's external Google Sheet — does not touch any
  // currently-open conversations. Nothing to save until a sheet is
  // actually configured (the API requires a spreadsheetId).
  const sheetConfigured = Boolean(sheetSettingsRaw && (sheetSettingsRaw.spreadsheetId as string | undefined));

  async function toggleGlobalAI() {
    if (globalAISaving || !sheetConfigured || !sheetSettingsRaw) return;
    const next = !globalAI;
    setGlobalAISaving(true);
    setGlobalAI(next);
    try {
      // The save endpoint rejects unknown fields — only send exactly what
      // it accepts, not the raw GET response (which also has id/studioId/
      // createdAt/updatedAt).
      const payload = {
        spreadsheetId: sheetSettingsRaw.spreadsheetId,
        tabName: sheetSettingsRaw.tabName,
        nameColumn: sheetSettingsRaw.nameColumn,
        firstNameColumn: sheetSettingsRaw.firstNameColumn,
        lastNameColumn: sheetSettingsRaw.lastNameColumn,
        emailColumn: sheetSettingsRaw.emailColumn,
        phoneColumn: sheetSettingsRaw.phoneColumn,
        sourceColumn: sheetSettingsRaw.sourceColumn,
        notesColumn: sheetSettingsRaw.notesColumn,
        dateColumn: sheetSettingsRaw.dateColumn,
        hotLeadColumn: sheetSettingsRaw.hotLeadColumn,
        trialPurchasedColumn: sheetSettingsRaw.trialPurchasedColumn,
        continueAiAfterGreeting: next,
        active: sheetSettingsRaw.active,
      };
      await api(`/api/v1/studios/${studioId}/leads/external-sheet-settings`, {
        method: 'POST',
        json: payload,
      });
      setSheetSettingsRaw((prev) => (prev ? { ...prev, continueAiAfterGreeting: next } : prev));
    } catch (err) {
      console.error('Failed to save continue-AI-after-greeting setting:', err);
      setGlobalAI(!next);
    } finally {
      setGlobalAISaving(false);
    }
  }

  async function handleDeleteSelectedConversations() {
    if (selectedConvIds.length === 0) return;
    if (!confirm(`Delete ${selectedConvIds.length} selected conversation(s)?`)) return;
    const ids = selectedConvIds;
    const prevConversations = conversations;
    setConversations((prev) => prev.filter((c) => !ids.includes(c.id)));
    setSelectedConvIds([]);
    try {
      await Promise.all(
        ids.map((id) =>
          api(`/api/v1/studios/${studioId}/messaging/conversations/${id}`, { method: 'DELETE' })
        )
      );
    } catch (err) {
      console.error('Failed to delete conversations:', err);
      setConversations(prevConversations);
    }
  }

  async function handleDeleteTemplate(id: string) {
    if (!confirm('Are you sure you want to delete this template?')) return;
    try {
      await api(`/api/v1/studios/${studioId}/messaging/templates/${id}`, {
        method: 'DELETE',
      });
      fetchTemplates();
    } catch (err) {
      console.error('Failed to delete template:', err);
    }
  }

  async function handleAiGenerate() {
    if (!aiPrompt.trim()) return;
    setGeneratingAi(true);
    try {
      const res = await api<{ body: string }>(`/api/v1/studios/${studioId}/messaging/ai/generate`, {
        method: 'POST',
        json: { prompt: aiPrompt.trim() },
      });
      setNewTplBody(res.body);
      setShowAiModal(false);
      setAiPrompt('');
    } catch (err) {
      console.error('Failed AI generation:', err);
    } finally {
      setGeneratingAi(false);
    }
  }

  // Handler calls for Trigger Links
  async function handleCreateTriggerLink(e: React.FormEvent) {
    e.preventDefault();
    if (!newLinkName.trim() || !newLinkUrl.trim()) return;
    try {
      if (editingLinkId) {
        await api(`/api/v1/studios/${studioId}/messaging/trigger-links/${editingLinkId}`, {
          method: 'PUT',
          json: {
            name: newLinkName.trim(),
            url: newLinkUrl.trim(),
          },
        });
        setEditingLinkId(null);
      } else {
        await api(`/api/v1/studios/${studioId}/messaging/trigger-links`, {
          method: 'POST',
          json: {
            name: newLinkName.trim(),
            url: newLinkUrl.trim(),
          },
        });
      }
      setNewLinkName('');
      setNewLinkUrl('');
      fetchTriggerLinks();
    } catch (err) {
      console.error('Failed to save trigger link:', err);
    }
  }

  async function handleDeleteTriggerLink(id: string) {
    if (!confirm('Are you sure you want to delete this trigger link?')) return;
    try {
      await api(`/api/v1/studios/${studioId}/messaging/trigger-links/${id}`, {
        method: 'DELETE',
      });
      fetchTriggerLinks();
    } catch (err) {
      console.error('Failed to delete trigger link:', err);
    }
  }

  // Handler calls for jobs
  async function handleSaveJob(e: React.FormEvent) {
    e.preventDefault();
    if (!newJobBody.trim() && !newJobMediaUrl.trim()) return;
    try {
      const scheduledForISO = newJobSchedTime ? new Date(newJobSchedTime).toISOString() : '';
      const atts = newJobMediaUrl.trim()
        ? [{ type: newJobMediaType, url: newJobMediaUrl.trim(), name: newJobFileName }]
        : [];
      if (editingJobId) {
        await api(`/api/v1/studios/${studioId}/messaging/jobs/${editingJobId}`, {
          method: 'PUT',
          json: {
            body: newJobBody.trim(),
            scheduledFor: scheduledForISO,
            attachments: atts,
          },
        });
        setEditingJobId(null);
      } else {
        if (selectedJobConvIds.length === 0) {
          alert('Please select at least one recipient');
          return;
        }
        setSchedulingInProgress(true);
        try {
          for (const recipientId of selectedJobConvIds) {
            let convId = recipientId;
            // A "lead:<id>" entry has no conversation yet — create one for
            // the lead's phone number first, then schedule against it like
            // any other recipient.
            if (recipientId.startsWith('lead:')) {
              const leadId = recipientId.slice('lead:'.length);
              const lead = leadsWithoutConversation.find((l) => l.id === leadId);
              if (!lead?.phone) continue;
              const conv = await api<Conversation>(
                `/api/v1/studios/${studioId}/messaging/conversations`,
                {
                  method: 'POST',
                  json: { channelKind: activeChannel, contactValue: lead.phone },
                },
              );
              convId = conv.id;
            }
            await api(`/api/v1/studios/${studioId}/messaging/jobs`, {
              method: 'POST',
              json: {
                conversationId: convId,
                body: newJobBody.trim(),
                scheduledFor: scheduledForISO,
                attachments: atts,
              },
            });
          }
          setSelectedJobConvIds([]);
          refreshConversations();
        } finally {
          setSchedulingInProgress(false);
        }
      }
      setNewJobBody('');
      setNewJobSchedTime('');
      setNewJobMediaUrl('');
      setNewJobFileName('');
      fetchJobs();
    } catch (err) {
      console.error('Failed to save scheduled message:', err);
    }
  }

  async function handleTriggerJob(id: number) {
    try {
      await api(`/api/v1/studios/${studioId}/messaging/jobs/${id}/trigger`, {
        method: 'POST',
      });
      setTimeout(fetchJobs, 300);
    } catch (err) {
      console.error('Failed to trigger job:', err);
    }
  }

  async function handleRetryAllBlocked() {
    setRetryingAllBlocked(true);
    try {
      const res = await api<{ retried: number }>(
        `/api/v1/studios/${studioId}/messaging/jobs/retry-blocked`,
        { method: 'POST' }
      );
      sessionStorage.setItem(
        'studiox_toast',
        JSON.stringify({
          message: `Retried ${res.retried} blocked message${res.retried === 1 ? '' : 's'}. Any still over the WhatsApp daily limit will go blocked again until it resets.`,
          type: 'success',
        })
      );
      window.dispatchEvent(new Event('studiox_toast_update'));
      setTimeout(fetchJobs, 300);
    } catch (err: any) {
      console.error('Failed to retry all blocked jobs:', err);
      sessionStorage.setItem(
        'studiox_toast',
        JSON.stringify({
          message: err?.message || 'Failed to retry blocked messages.',
          type: 'error',
        })
      );
      window.dispatchEvent(new Event('studiox_toast_update'));
    } finally {
      setRetryingAllBlocked(false);
    }
  }

  async function handleCancelJob(id: number) {
    if (!confirm('Are you sure you want to cancel this scheduled message?')) return;
    try {
      await api(`/api/v1/studios/${studioId}/messaging/jobs/${id}`, {
        method: 'DELETE',
      });
      fetchJobs();
    } catch (err) {
      console.error('Failed to cancel job:', err);
    }
  }

  if (authError) {
    return null;
  }

  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden bg-[var(--bg-card)] border-x border-b border-[var(--border-default)]",
        isGlass && "bg-transparent",
      )}
    >
      {mounted && (
        <>
          <HeaderActionsCenter>
            <div
              ref={inboxTabScrollRef}
              className="inline-flex max-w-[560px] items-center gap-1 overflow-x-auto no-scrollbar rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] py-1 pl-1 pr-2 shadow-lg scroll-smooth"
            >
              {(
                [
                  { id: 'conversations', label: 'Conversations', icon: MessagesSquare },
                  { id: 'escalation', label: 'Escalation', icon: AlertTriangle },
                  { id: 'automated_messages', label: 'Manual Actions', icon: Play },
                  { id: 'snippets', label: 'Snippets', icon: FileText },
                  { id: 'trigger_links', label: 'Trigger Links', icon: LinkIcon },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setCurrentTab(t.id)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition-all whitespace-nowrap shrink-0",
                    currentTab === t.id
                      ? "text-white shadow"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-page)] hover:text-[var(--text-primary)]"
                  )}
                  style={currentTab === t.id ? { background: 'var(--accent, #7c3aed)' } : undefined}
                >
                  <t.icon className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">{t.label}</span>
                  {t.id === 'escalation' && escalatedConversations.length > 0 && (
                    <span className="grid h-4 min-w-[16px] place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white">
                      {escalatedConversations.length}
                    </span>
                  )}
                </button>
              ))}
              {currentTab === 'automated_messages' && (
                <>
                  <span className="mx-1 h-4 w-px shrink-0 bg-[var(--border-default)]" />
                  {(
                    [
                      { id: 'scheduled', label: 'Scheduled Messages' },
                      { id: 'broadcasts', label: 'Broadcasts' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setManualActionsSubTab(s.id)}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-[11px] font-bold transition-all whitespace-nowrap shrink-0",
                        manualActionsSubTab === s.id
                          ? "text-white shadow"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-page)] hover:text-[var(--text-primary)]"
                      )}
                      style={manualActionsSubTab === s.id ? { background: 'var(--accent, #7c3aed)' } : undefined}
                    >
                      {s.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          </HeaderActionsCenter>
          <HeaderActions>
            <select
              value={activeChannel}
              onChange={(e) => handleChannelSwitch(e.target.value as ChannelKind)}
              className={cn(
                "rounded-lg border px-2 py-1 text-[10px] font-black uppercase tracking-wider focus:outline-none cursor-pointer shadow-sm",
                isGlass
                  ? "border-white/30 bg-white/30 text-[var(--text-primary)] backdrop-blur-xl dark:border-white/10 dark:bg-white/10"
                  : "border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)]",
              )}
              suppressHydrationWarning
            >
              <option value="whatsapp_web">WhatsApp (QR / Web)</option>
              <option value="whatsapp_meta">WhatsApp (Cloud API)</option>
              <option value="instagram_meta">Instagram</option>
              <option value="messenger_meta">Messenger</option>
              <option value="sms">SMS</option>
              <option value="telegram_mtproto">Telegram (QR)</option>
              <option value="telegram">Telegram (Bot)</option>
            </select>
          </HeaderActions>
        </>
      )}

      {/* ── Tab Content Renderer ─────────────────── */}
      <div className="flex flex-1 min-h-0">
        {(currentTab === 'conversations' || currentTab === 'escalation') && (
          <>
            {/* Sidebar — full-width list on mobile, hidden once a chat is
                open there; always a fixed-width column alongside the chat
                pane from sm upward. The Escalation tab reuses this exact
                layout, backed by activeListConversations (escalated-only)
                instead of the regular conversations list. */}
            <aside
              className={cn(
                "w-full shrink-0 flex-col border-r border-[var(--border-default)] sm:flex sm:w-80 bg-[var(--bg-card)]",
                isGlass && "border-white/20 dark:border-white/10",
                mobileChatOpen ? "hidden sm:flex" : "flex"
              )}
              style={glassPanelStyle}
            >

              {currentTab === 'escalation' && (
                <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--border-default)] bg-rose-50/60 dark:bg-rose-950/20">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-700 dark:text-rose-300">
                    Escalated — needs a human
                  </span>
                  <span className="ml-auto grid h-4 min-w-[16px] place-items-center rounded-full bg-rose-500 px-1 text-[8px] font-black text-white">
                    {escalatedConversations.length}
                  </span>
                </div>
              )}

              {/* Google Sheet leads AI toggle */}
              {currentTab === 'conversations' && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border-default)]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Bot className={cn('h-3.5 w-3.5 shrink-0', globalAI ? 'text-emerald-500' : 'text-zinc-400')} />
                    <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      AI Auto-Reply (Sheet Leads)
                    </span>
                  </div>
                  <p className="mt-0.5 text-[9px] font-semibold leading-snug text-zinc-400">
                    {!sheetConfigured
                      ? 'Configure a Google Sheet import in Settings to use this.'
                      : globalAI
                      ? 'New Google Sheet leads keep chatting with AI after their first greeting.'
                      : 'New Google Sheet leads get only their first greeting — no AI follow-up.'}
                  </p>
                </div>
                <button
                  onClick={toggleGlobalAI}
                  disabled={globalAISaving || !sheetConfigured}
                  title={!sheetConfigured
                    ? 'Configure a Google Sheet import in Settings first'
                    : globalAI
                    ? 'Turn off: new sheet leads will only get the initial greeting, no AI follow-up'
                    : 'Turn on: new sheet leads will keep chatting with AI after the greeting'}
                  className={cn(
                    'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-300 focus:outline-none disabled:opacity-50',
                    globalAI ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-700',
                  )}
                >
                  <span className={cn(
                    'pointer-events-none flex h-4 w-4 items-center justify-center rounded-full bg-white shadow transition-transform duration-300',
                    globalAI ? 'translate-x-4' : 'translate-x-0.5',
                  )}>
                    {globalAISaving
                      ? <Loader2 className="h-2.5 w-2.5 animate-spin text-zinc-400" />
                      : <Bot className={cn('h-2 w-2', globalAI ? 'text-emerald-600' : 'text-zinc-400')} />
                    }
                  </span>
                </button>
              </div>
              )}

              {/* Inbox Tabs (Unread, All, Recents, Starred) */}
              {currentTab === 'conversations' && (
              <div className="px-3 pt-2 pb-0 border-b border-[var(--border-default)] bg-[var(--bg-card)]">
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => setInboxTab('all')}
                    className={cn(
                      "flex flex-col items-center gap-1.5 pb-2 flex-1 text-[10px] font-black uppercase tracking-wider transition-all border-b-2",
                      inboxTab === 'all'
                        ? "border-brand-500 text-brand-500 dark:text-brand-400"
                        : "border-transparent text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                    )}
                  >
                    <Inbox className="h-4 w-4" />
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setInboxTab('unread')}
                    className={cn(
                      "flex flex-col items-center gap-1.5 pb-2 flex-1 text-[10px] font-black uppercase tracking-wider transition-all border-b-2",
                      inboxTab === 'unread'
                        ? "border-brand-500 text-brand-500 dark:text-brand-400"
                        : "border-transparent text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                    )}
                  >
                    <div className="relative">
                      <Mail className="h-4 w-4" />
                      {conversations.filter(c => c.unreadCount > 0).length > 0 && (
                        <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-brand-500 px-1 text-[8px] font-black text-white leading-none shadow-sm">
                          {conversations.filter(c => c.unreadCount > 0).length}
                        </span>
                      )}
                    </div>
                    Unread
                  </button>
                  <button
                    type="button"
                    onClick={() => setInboxTab('recents')}
                    className={cn(
                      "flex flex-col items-center gap-1.5 pb-2 flex-1 text-[10px] font-black uppercase tracking-wider transition-all border-b-2",
                      inboxTab === 'recents'
                        ? "border-brand-500 text-brand-500 dark:text-brand-400"
                        : "border-transparent text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                    )}
                  >
                    <Clock className="h-4 w-4" />
                    Recents
                  </button>
                  <button
                    type="button"
                    onClick={() => setInboxTab('starred')}
                    className={cn(
                      "flex flex-col items-center gap-1.5 pb-2 flex-1 text-[10px] font-black uppercase tracking-wider transition-all border-b-2",
                      inboxTab === 'starred'
                        ? "border-brand-500 text-brand-500 dark:text-brand-400"
                        : "border-transparent text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                    )}
                  >
                    <Star className="h-4 w-4" />
                    Starred
                  </button>
                </div>
              </div>
              )}

              {/* Select All and Filter Row — the checkbox/"select all"
                  side only shows once selectionMode is on (double-click a
                  row to enter it); otherwise this row is just the filter
                  toggle on the right. */}
              <div className="px-4 py-2 flex items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-card)] shrink-0 z-10">
                {selectionMode ? (
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={activeListConversations.length > 0 && selectedConvIds.length === activeListConversations.length}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedConvIds(activeListConversations.map((c) => c.id));
                      } else {
                        setSelectedConvIds([]);
                      }
                    }}
                    className="rounded border-zinc-300 dark:border-zinc-700 bg-transparent text-brand-500 focus:ring-brand-500 h-3.5 w-3.5 cursor-pointer"
                  />
                  <span className="text-[10px] font-black uppercase tracking-wider text-zinc-400">
                    {selectedConvIds.length > 0 ? `${selectedConvIds.length} Selected` : 'Select all'}
                  </span>
                </div>
                ) : <div />}
                {selectedConvIds.length > 0 ? (
                  <div className="flex items-center gap-1.5 animate-in fade-in duration-200">
                    <button
                      type="button"
                      onClick={() => {
                        const allStarred = selectedConvIds.every(
                          (id) => activeListConversations.find((c) => c.id === id)?.isStarred
                        );
                        const next = !allStarred;
                        const ids = selectedConvIds;
                        ids.forEach((id) => setConversationStarred(id, next));
                        // Don't clear selection — user may want to unstar immediately
                        Promise.all(
                          ids.map((id) =>
                            api(`/api/v1/studios/${studioId}/messaging/conversations/${id}/star`, {
                              method: 'POST',
                              json: { starred: next },
                            })
                          )
                        ).catch((err) => {
                          console.error('Failed to save starred conversations', err);
                          ids.forEach((id) => setConversationStarred(id, allStarred));
                        });
                      }}
                      className={cn(
                        "p-1 rounded transition-colors",
                        selectedConvIds.every((id) => activeListConversations.find((c) => c.id === id)?.isStarred)
                          ? "text-amber-500 hover:text-zinc-400"
                          : "text-zinc-400 hover:text-amber-500"
                      )}
                      title={selectedConvIds.every((id) => activeListConversations.find((c) => c.id === id)?.isStarred) ? "Unstar selected" : "Star selected"}
                    >
                      <Star className={cn("h-3.5 w-3.5", selectedConvIds.every((id) => activeListConversations.find((c) => c.id === id)?.isStarred) ? "fill-current" : "fill-none")} />
                    </button>
                    {currentTab === 'conversations' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSelectedConversations()}
                      className="p-1 text-zinc-400 hover:text-rose-500 rounded transition-colors"
                      title="Delete selected"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedConvIds([])}
                      className="p-1 text-zinc-400 hover:text-zinc-600 rounded transition-colors ml-1"
                      title="Clear selection"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>

              {/* New Conversation Input (Conversations tab only — starting a
                  brand-new chat doesn't apply to the escalated-only list) */}
              {currentTab === 'conversations' ? (
              <div className="px-4 py-3 border-b border-[var(--border-default)] bg-[var(--bg-card)]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    createConversation();
                  }}
                  className="group relative"
                >
                  <input
                    type="text"
                    value={newReceiverValue}
                    onChange={(e) => setNewReceiverValue(e.target.value)}
                    placeholder={
                      activeChannel === 'whatsapp_meta' || activeChannel === 'whatsapp_web' || activeChannel === 'sms'
                        ? 'Search name/number, or start new...'
                        : activeChannel === 'telegram' || activeChannel === 'telegram_mtproto'
                        ? 'Search, or Telegram chat ID...'
                        : 'Search, or Messenger ID...'
                    }
                    className={cn(
                      "w-full rounded-lg border py-1.5 pl-3 pr-10 text-xs font-semibold placeholder:text-zinc-400 focus:border-[var(--accent)] focus:outline-none",
                      isGlass
                        ? "border-white/30 bg-white/30 text-[var(--text-primary)] backdrop-blur-xl dark:border-white/10 dark:bg-white/10"
                        : "border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)]",
                    )}
                    suppressHydrationWarning
                  />
                  <button
                    type="submit"
                    disabled={!newReceiverValue.trim() || creatingConversation}
                    className="absolute right-1 top-1/2 -translate-y-1/2 grid h-6.5 w-6.5 place-items-center rounded-lg text-white transition-all disabled:opacity-0"
                    style={{ background: 'var(--accent, #7c3aed)' }}
                    suppressHydrationWarning
                  >
                    <Send className="h-3 w-3" />
                  </button>
                </form>
              </div>
              ) : (
              <div className="px-4 py-3 border-b border-[var(--border-default)] bg-[var(--bg-card)]">
                <input
                  type="text"
                  value={newReceiverValue}
                  onChange={(e) => setNewReceiverValue(e.target.value)}
                  placeholder="Search escalated contacts..."
                  className={cn(
                    "w-full rounded-lg border py-1.5 px-3 text-xs font-semibold placeholder:text-zinc-400 focus:border-[var(--accent)] focus:outline-none",
                    isGlass
                      ? "border-white/30 bg-white/30 text-[var(--text-primary)] backdrop-blur-xl dark:border-white/10 dark:bg-white/10"
                      : "border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)]",
                  )}
                  suppressHydrationWarning
                />
              </div>
              )}

              {/* Conversation List — filtered live by the box above, matching
                  against contact name and number (both the raw JID/value and
                  its display-cleaned form), so typing a saved contact's name
                  or a phone number narrows the list the same way it would in
                  a normal chat app's search bar. Falls through to the New
                  Conversation Input's existing "start a chat with this
                  number" behavior on submit when nothing matches. */}
              <div
                className="flex-1 overflow-y-auto thin-scrollbar"
                onScroll={currentTab === 'escalation' ? undefined : handleConversationListScroll}
              >
                {mounted && currentTab === 'escalation' && activeListConversations.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-zinc-400">
                    <UserCheck className="h-8 w-8" />
                    <p className="text-xs font-bold">No conversations are currently escalated.</p>
                    <p className="max-w-xs text-[11px] text-zinc-400">
                      When a decision tree routes a chat to a human (an &ldquo;escalate&rdquo; node), it shows up here instead of the regular Conversations list.
                    </p>
                  </div>
                ) : mounted ? (
                  <ul className="space-y-0">
                    {activeListConversations
                      .filter((c) => {
                        const query = newReceiverValue.trim().toLowerCase();
                        if (!query) return true;
                        const name = (c.contactDisplayName || '').toLowerCase();
                        const val = (c.contactValue || '').toLowerCase();
                        const cleanVal = displayContact(c.contactValue || '').toLowerCase();
                        return name.includes(query) || val.includes(query) || cleanVal.includes(query);
                      })
                      .map((c) => (
                      <li key={c.id}>
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedId(c.id)}
                          onDoubleClick={() => {
                            setSelectionMode(true);
                            setSelectedConvIds((prev) => (prev.includes(c.id) ? prev : [...prev, c.id]));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedId(c.id);
                            }
                          }}
                          className={cn(
                            'group relative flex w-full items-center gap-2.5 px-3 py-2 text-left transition-all duration-350 cursor-pointer border-l-4 focus:outline-none',
                            selectedId === c.id
                              ? 'border-[var(--accent)]'
                              : selectedConvIds.includes(c.id)
                              ? 'border-teal-400 bg-teal-50/60 dark:bg-teal-900/20'
                              : 'border-transparent hover:bg-[var(--bg-card)]',
                          )}
                          style={
                            selectedId === c.id
                              ? { background: 'color-mix(in srgb, var(--accent, #7c3aed) 14%, var(--bg-card))' }
                              : undefined
                          }
                          suppressHydrationWarning
                        >
                          {selectionMode && (
                            <input
                              type="checkbox"
                              checked={selectedConvIds.includes(c.id)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedConvIds((prev) => [...prev, c.id]);
                                } else {
                                  setSelectedConvIds((prev) => prev.filter((id) => id !== c.id));
                                }
                              }}
                              className="rounded border-zinc-300 dark:border-zinc-700 bg-transparent text-brand-500 focus:ring-brand-500 h-3.5 w-3.5 cursor-pointer shrink-0 animate-in fade-in zoom-in-95 duration-150"
                            />
                          )}
                          <ChannelAvatar kind={c.channelKind} name={c.contactDisplayName || c.contactValue} active={selectedId === c.id} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate text-xs font-black text-zinc-800 dark:text-zinc-100">
                                {c.contactDisplayName || displayContact(c.contactValue)}
                              </span>
                              <span
                                className="shrink-0 text-[9px] font-semibold text-zinc-400"
                                suppressHydrationWarning
                              >
                                {formatChatListTimestamp(c.lastMessageAt)}
                              </span>
                            </div>
                            
                            <p className="mt-0.5 truncate text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                              {c.lastMessageDirection === 'outbound' && <span className="text-zinc-400">You: </span>}
                              {c.lastMessagePreview}
                            </p>

                            <div className="mt-1.5 flex items-center justify-between">
                              <div className="flex items-center gap-1.5 shrink-0">
                                {currentTab === 'escalation' && c.escalatedReason && (
                                  <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wider text-rose-700 bg-rose-100 dark:bg-rose-900/40 dark:text-rose-300 shrink-0">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    {c.escalatedReason}
                                  </span>
                                )}
                                {c.leadStatus && (
                                  <span className={cn(
                                    "px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase tracking-wider shrink-0",
                                    getLeadStatusStyles(c.leadStatus, selectedId === c.id)
                                  )}>
                                    {getLeadStatusLabel(c.leadStatus)}
                                  </span>
                                )}
                                {c.assignedTo && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-bold uppercase bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-400 shrink-0">
                                    {c.assignedTo.split('@')[0]}
                                  </span>
                                )}
                              </div>
                              
                              <div className="flex items-center gap-1.5">
                                {c.unreadCount > 0 && (
                                  <span className="grid h-4 min-w-[16px] place-items-center rounded-full bg-brand-500 px-1 text-[8px] font-black text-white">
                                    {c.unreadCount}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => toggleStar(e, c.id, c.isStarred)}
                                  className={cn(
                                    "p-0.5 rounded transition-all hover:scale-110 active:scale-90",
                                    c.isStarred
                                      ? "text-amber-500"
                                      : "text-zinc-300 hover:text-zinc-500 dark:text-zinc-600 dark:hover:text-zinc-400"
                                  )}
                                >
                                  <Star className={cn("h-3.5 w-3.5", c.isStarred ? "fill-current" : "fill-none")} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex h-full items-center justify-center p-8">
                    <div className="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-brand-500" />
                  </div>
                )}
                {mounted && currentTab !== 'escalation' && loadingMoreConversations && (
                  <div className="flex items-center justify-center py-3">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-brand-500" />
                  </div>
                )}
              </div>
            </aside>

            {/* Main Chat Pane — hidden on mobile until a conversation is
                opened (back button below returns to the list); always
                visible alongside the sidebar from sm upward. */}
            <section className={cn("min-w-0 flex-1 flex-col relative sm:flex", mobileChatOpen ? "flex" : "hidden")}>
              {selected ? (
                <>
                  <header
                    className={cn(
                      "z-10 flex h-14 items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-card)] px-5 shrink-0",
                      isGlass && "border-white/20 dark:border-white/10",
                    )}
                    style={glassBarStyle}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => setMobileChatOpen(false)}
                        className="shrink-0 -ml-1 p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/10 sm:hidden"
                        title="Back to conversations"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                    <div
                      className="flex items-center gap-3 cursor-pointer select-none min-w-0"
                      onClick={() => setShowDetailsPanel(!showDetailsPanel)}
                      title="Toggle details panel"
                    >
                      <ChannelAvatar
                        kind={selected.channelKind}
                        name={selected.contactDisplayName || displayContact(selected.contactValue)}
                        hideBadgeOnMobile
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-black text-zinc-900 dark:text-zinc-100">
                          {selected.contactDisplayName || displayContact(selected.contactValue)}
                        </div>
                        <div className="flex items-center gap-1.5 truncate text-[9px] font-bold uppercase tracking-[0.15em] text-zinc-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          {channelLabel(selected.channelKind)}{selected.contactDisplayName && selected.contactDisplayName !== displayContact(selected.contactValue) ? ` · ${displayContact(selected.contactValue)}` : ''}
                        </div>
                      </div>
                    </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {selected.leadId && (
                        <div className="relative mr-2 hidden sm:block">
                          <select
                            value={selected.assignedTo || ''}
                            onChange={(e) => handleAssigneeChange(e.target.value)}
                            className="appearance-none pl-2.5 pr-6 py-1 rounded border border-[var(--border-default)] text-[10px] font-bold text-zinc-600 dark:text-zinc-400 bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
                            title="Assign Owner"
                          >
                            <option value="">Unassigned</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.email}>
                                {u.email.split('@')[0]}
                              </option>
                            ))}
                            {selected.assignedTo && !users.some(u => u.email === selected.assignedTo) && (
                              <option value={selected.assignedTo}>{selected.assignedTo.split('@')[0]}</option>
                            )}
                          </select>
                          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[6px] text-zinc-400 pointer-events-none">▼</span>
                        </div>
                      )}
                      <button className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors" title="Call contact">
                        <Phone className="h-4 w-4" />
                      </button>
                      <button className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors" title="Video call">
                        <Video className="h-4 w-4" />
                      </button>
                      <button
                        onClick={(e) => toggleStar(e, selected.id, selected.isStarred)}
                        className={cn(
                          "p-2 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all",
                          selected.isStarred ? "text-amber-500" : "text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                        )}
                        title={selected.isStarred ? "Unstar conversation" : "Star conversation"}
                      >
                        <Star className={cn("h-4 w-4", selected.isStarred ? "fill-current" : "fill-none")} />
                      </button>
                      <button className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors" title="Tags">
                        <Tag className="h-4 w-4" />
                      </button>
                      <button className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors" title="Archive">
                        <Archive className="h-4 w-4" />
                      </button>
                      {selected.escalatedAt && (
                        <button
                          type="button"
                          onClick={() => resolveEscalation(selected.id)}
                          className="ml-1 rounded bg-emerald-500 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-emerald-600 transition-colors"
                          title="Mark this escalation as resolved"
                        >
                          Resolve escalation
                        </button>
                      )}
                    </div>
                  </header>

                  {selected.escalatedAt && (
                    <div className="flex items-center gap-2 border-b border-rose-200 bg-rose-50/60 px-5 py-2 dark:border-rose-900/50 dark:bg-rose-950/20 shrink-0">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                        {selected.escalatedReason || 'Escalated'}
                      </span>
                      <span className="text-[9px] font-semibold text-rose-500/80" suppressHydrationWarning>
                        {relativeTime(selected.escalatedAt)}
                      </span>
                    </div>
                  )}

                  <div
                    ref={messagesScrollRef}
                    onScroll={handleMessagesScroll}
                    className="relative flex-1 overflow-y-auto thin-scrollbar px-5 py-6 bg-[var(--bg-card)] [.glass_&]:bg-transparent"
                  >
                    <div className="relative">
                      {loadingMessages && messages.length === 0 ? (
                        <div className="grid h-full place-items-center py-20">
                          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
                        </div>
                      ) : (
                        <ul className="space-y-3">
                          {loadingMoreMessages && (
                            <li className="flex justify-center py-2">
                              <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-brand-500" />
                            </li>
                          )}
                          {messages.map((m, i) => {
                            const prev = i > 0 ? messages[i - 1] : undefined;
                            const showDivider = !prev || dayKey(m.sentAt) !== dayKey(prev.sentAt);
                            return (
                              <Fragment key={m.id}>
                                {showDivider && (
                                  <li className="flex justify-center py-1" suppressHydrationWarning>
                                    <span className="rounded-full bg-zinc-100 px-3 py-1 text-[10px] font-bold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                                      {formatDayDivider(m.sentAt)}
                                    </span>
                                  </li>
                                )}
                                <MessageBubble
                                  msg={m}
                                  canDelete={selected.channelKind === 'whatsapp_web'}
                                  onDelete={() => deleteMessage(selected.id, m.id)}
                                />
                              </Fragment>
                            );
                          })}
                          <li ref={messagesEndRef} className="h-2" />
                        </ul>
                      )}
                    </div>
                  </div>

                  <footer
                    className={cn(
                      "z-10 border-t border-[var(--border-default)] p-4 bg-[var(--bg-card)] shrink-0",
                      isGlass && "border-white/20 dark:border-white/10",
                    )}
                    style={glassBarStyle}
                  >
                    {/* Hidden file input */}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,video/*,.pdf,.doc,.docx"
                      className="hidden"
                      onChange={handleFileSelect}
                    />

                    {/* Attached file preview — like WhatsApp */}
                    {attachedMediaUrl && (
                      <div className="mb-2 relative w-max max-w-[200px] rounded-2xl overflow-hidden border-2 border-violet-400/40 shadow-lg">
                        {attachedMediaType === 'image' ? (
                          <img
                            src={attachedMediaUrl}
                            alt="Attachment preview"
                            className="w-full h-32 object-cover"
                          />
                        ) : attachedMediaType === 'video' ? (
                          <video src={attachedMediaUrl} className="w-full h-32 object-cover" muted />
                        ) : (
                          <div className="flex items-center gap-2 px-3 py-4 bg-violet-50 dark:bg-neutral-800">
                            <FileText className="h-8 w-8 text-violet-500 shrink-0" />
                            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 truncate">{attachedFileName}</span>
                          </div>
                        )}
                        {/* Remove button */}
                        <button
                          type="button"
                          onClick={() => { setAttachedMediaUrl(''); setAttachedFileName(''); }}
                          className="absolute top-1 right-1 p-1 rounded-full bg-black/50 hover:bg-black/70 text-white transition-all"
                        >
                          <X className="h-3 w-3" />
                        </button>
                        {attachedFileName && (
                          <div className="absolute bottom-0 left-0 right-0 bg-black/40 px-2 py-0.5 text-[9px] text-white font-semibold truncate">
                            {attachedFileName}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Upload progress */}
                    {uploadingMedia && (
                      <div className="mb-2 flex items-center gap-2 text-xs text-violet-500 font-semibold">
                        <Loader2 className="h-4 w-4 animate-spin" /> Uploading...
                      </div>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        send();
                      }}
                      className="flex items-end gap-3"
                    >
                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAttachmentMenu(!showAttachmentMenu);
                            setShowTemplatesPopover(false);
                            setShowLinksPopover(false);
                            setTemplateSearchQuery('');
                            setLinkSearchQuery('');
                            setVisibleTemplatesCount(4);
                            setVisibleLinksCount(4);
                          }}
                          className={cn(
                            "flex h-10 w-10 items-center justify-center rounded border border-zinc-200 bg-zinc-50 text-zinc-650 hover:bg-zinc-100 hover:text-zinc-700 transition-all dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800",
                            (showAttachmentMenu || showTemplatesPopover || showLinksPopover || attachedMediaUrl) && "bg-brand-500 border-brand-500 text-white hover:bg-brand-600 dark:bg-brand-500 dark:text-white"
                          )}
                          title="Attach templates, links, or files"
                        >
                          {uploadingMedia ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : (
                            <Paperclip className="h-5 w-5" />
                          )}
                        </button>

                        {/* Dropdowns relative to this Paperclip button container */}
                        {/* 1. Main Menu */}
                        {showAttachmentMenu && (
                          <div className="absolute bottom-12 left-0 z-35 w-48 p-1.5 rounded border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900 space-y-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShowTemplatesPopover(true);
                                setShowAttachmentMenu(false);
                                setTemplateSearchQuery('');
                                setVisibleTemplatesCount(4);
                              }}
                              className="flex items-center gap-2.5 w-full text-left px-3 py-2 rounded text-xs font-bold text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <span className="font-semibold text-xs tracking-wider">{`{...}`}</span> Templates
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowLinksPopover(true);
                                setShowAttachmentMenu(false);
                                setLinkSearchQuery('');
                                setVisibleLinksCount(4);
                              }}
                              className="flex items-center gap-2.5 w-full text-left px-3 py-2 rounded text-xs font-bold text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <LinkIcon className="h-3.5 w-3.5" /> Tracked Link
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                fileInputRef.current?.click();
                                setShowAttachmentMenu(false);
                              }}
                              className="flex items-center gap-2.5 w-full text-left px-3 py-2 rounded text-xs font-bold text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <ImageIcon className="h-3.5 w-3.5" /> Photo / File
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                insertAvailability();
                                setShowAttachmentMenu(false);
                              }}
                              className="flex items-center gap-2.5 w-full text-left px-3 py-2 rounded text-xs font-bold text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Calendar className="h-3.5 w-3.5" /> Availability
                            </button>
                          </div>
                        )}

                        {/* 2. Templates popover */}
                        {showTemplatesPopover && (
                          <div 
                            onScroll={(e) => {
                              const target = e.currentTarget;
                              if (target.scrollHeight - target.scrollTop <= target.clientHeight + 10) {
                                setVisibleTemplatesCount((prev) => prev + 4);
                              }
                            }}
                            className="absolute bottom-12 left-0 z-35 w-64 max-h-48 overflow-y-auto p-1.5 rounded border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900 space-y-0.5"
                          >
                            <div className="flex items-center gap-2 px-2 py-1 border-b border-zinc-150 dark:border-zinc-800 mb-1">
                              <input
                                type="text"
                                placeholder="Search templates..."
                                value={templateSearchQuery}
                                onChange={(e) => {
                                  setTemplateSearchQuery(e.target.value);
                                  setVisibleTemplatesCount(4);
                                }}
                                className="flex-1 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded px-2 py-0.5 text-[11px] text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
                                autoFocus
                              />
                              <button 
                                type="button" 
                                onClick={() => {
                                  setShowTemplatesPopover(false);
                                  setShowAttachmentMenu(true);
                                  setTemplateSearchQuery('');
                                }}
                                className="text-[10px] font-bold text-brand-500 hover:underline shrink-0"
                              >
                                Back
                              </button>
                            </div>
                            {(() => {
                              const filteredTemplates = templates.filter(t => 
                                t.name.toLowerCase().includes(templateSearchQuery.toLowerCase()) ||
                                t.body.toLowerCase().includes(templateSearchQuery.toLowerCase())
                              );
                              const displayedTemplates = filteredTemplates.slice(0, visibleTemplatesCount);

                              if (filteredTemplates.length === 0) {
                                return <div className="text-[10px] font-semibold text-zinc-400 p-2 text-center">No templates found</div>;
                              }
                              return displayedTemplates.map((t) => (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => {
                                    setDraft((d) => d + (d ? '\n' : '') + t.body);
                                    if (t.attachments && t.attachments.length > 0) {
                                      const att = t.attachments[0];
                                      if (att) {
                                        const url = att.url || '';
                                        setAttachedMediaUrl(url);
                                        setAttachedMediaType(att.type as 'image'|'video'|'document' || 'image');
                                        setAttachedFileName(url.split('/').pop() || '');
                                      }
                                    }
                                    setShowTemplatesPopover(false);
                                  }}
                                  className="w-full text-left p-2 rounded text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800 truncate"
                                >
                                  {t.name}
                                </button>
                              ));
                            })()}
                          </div>
                        )}

                        {/* 3. Tracked Link popover */}
                        {showLinksPopover && (
                          <div 
                            onScroll={(e) => {
                              const target = e.currentTarget;
                              if (target.scrollHeight - target.scrollTop <= target.clientHeight + 10) {
                                setVisibleLinksCount((prev) => prev + 4);
                              }
                            }}
                            className="absolute bottom-12 left-0 z-35 w-64 max-h-48 overflow-y-auto p-1.5 rounded border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900 space-y-0.5"
                          >
                            <div className="flex items-center gap-2 px-2 py-1 border-b border-zinc-150 dark:border-zinc-800 mb-1">
                              <input
                                type="text"
                                placeholder="Search links..."
                                value={linkSearchQuery}
                                onChange={(e) => {
                                  setLinkSearchQuery(e.target.value);
                                  setVisibleLinksCount(4);
                                }}
                                className="flex-1 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded px-2 py-0.5 text-[11px] text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
                                autoFocus
                              />
                              <button 
                                type="button" 
                                onClick={() => {
                                  setShowLinksPopover(false);
                                  setShowAttachmentMenu(true);
                                  setLinkSearchQuery('');
                                }}
                                className="text-[10px] font-bold text-brand-500 hover:underline shrink-0"
                              >
                                Back
                              </button>
                            </div>
                            {(() => {
                              const filteredLinks = triggerLinks.filter(l => 
                                l.name.toLowerCase().includes(linkSearchQuery.toLowerCase()) ||
                                l.url.toLowerCase().includes(linkSearchQuery.toLowerCase())
                              );
                              const displayedLinks = filteredLinks.slice(0, visibleLinksCount);

                              if (filteredLinks.length === 0) {
                                return <div className="text-[10px] font-semibold text-zinc-400 p-2 text-center">No links found</div>;
                              }
                              return displayedLinks.map((l) => {
                                const trackedUrl = `http://localhost:8080/api/v1/links/${l.id}?leadId=${selected.leadId || ''}`;
                                return (
                                  <button
                                    key={l.id}
                                    type="button"
                                    onClick={() => {
                                      setDraft((d) => d + (d ? ' ' : '') + trackedUrl);
                                      setShowLinksPopover(false);
                                    }}
                                    className="w-full text-left p-2 rounded text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800 truncate"
                                  >
                                    {l.name}
                                  </button>
                                );
                              });
                            })()}
                          </div>
                        )}
                      </div>

                      <div className="relative flex-1">
                        <textarea
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              send();
                            }
                          }}
                          rows={1}
                          placeholder="Type a message... (Enter to send)"
                          className={cn(
                            "block min-h-[40px] max-h-32 w-full resize-none rounded-xl border px-4 py-2 text-sm font-semibold placeholder:text-zinc-400 focus:border-[var(--accent)] focus:outline-none",
                            isGlass
                              ? "border-white/30 bg-white/40 text-[var(--text-primary)] backdrop-blur-xl dark:border-white/10 dark:bg-white/10"
                              : "border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)]",
                          )}
                          suppressHydrationWarning
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={(!draft.trim() && !attachedMediaUrl.trim()) || sending || uploadingMedia}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white transition-all disabled:opacity-40"
                        style={{ background: 'var(--accent, #7c3aed)' }}
                        suppressHydrationWarning
                      >
                        <Send className="h-4.5 w-4.5" />
                      </button>
                    </form>
                  </footer>
                </>
              ) : (
                /* Empty state */
                <div className="grid flex-1 place-items-center px-6 text-center bg-transparent">
                  <div className="max-w-sm rounded-3xl bg-[var(--bg-card)] p-10 shadow-sm [.glass_&]:border [.glass_&]:border-white/20 [.glass_&]:bg-white/30 [.glass_&]:backdrop-blur-2xl [.glass_&]:dark:border-white/10 [.glass_&]:dark:bg-zinc-900/30">
                    <div className="relative mx-auto mb-6 grid h-16 w-16 place-items-center">
                      <div className="relative grid h-16 w-16 place-items-center rounded bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400">
                        <MessagesSquare className="h-8 w-8" />
                      </div>
                    </div>
                    <h3 className="text-base font-black text-zinc-800 dark:text-zinc-100">Select a Conversation</h3>
                    <p className="mt-2.5 text-xs font-semibold leading-relaxed text-zinc-500 dark:text-zinc-500">
                      Choose a chat from the sidebar, or use the input box to start a new conversation.
                    </p>
                    <div className="mt-6 flex flex-wrap justify-center gap-2">
                      <div className="flex items-center gap-1.5 px-3 py-1 text-[10px] font-black uppercase border border-violet-200 dark:border-violet-800 text-violet-600 dark:text-violet-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />WhatsApp
                      </div>
                      <div className="flex items-center gap-1.5 px-3 py-1 text-[10px] font-black uppercase border border-pink-200 dark:border-pink-800 text-pink-600 dark:text-pink-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-pink-500" />Instagram
                      </div>
                      <div className="flex items-center gap-1.5 px-3 py-1 text-[10px] font-black uppercase border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />Messenger
                      </div>
                      <div className="flex items-center gap-1.5 px-3 py-1 text-[10px] font-black uppercase border border-sky-200 dark:border-sky-800 text-sky-600 dark:text-sky-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />SMS
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {selected && showDetailsPanel && (
              <ContactDetailsPanel
                studioId={studioId}
                conversation={selected}
                onClose={() => setShowDetailsPanel(false)}
                onLeadUpdated={handleLeadUpdated}
                onAIToggle={handleConversationAIToggle}
              />
            )}
          </>
        )}

        {currentTab === 'automated_messages' && renderAutomatedMessages()}
        {currentTab === 'snippets' && renderSnippets()}
        {currentTab === 'trigger_links' && renderTriggerLinks()}
      </div>
    </div>
  );

  // Render layouts
  function renderAutomatedMessages() {
    // Recipients list for Schedule Message: existing conversations plus
    // leads that don't have one yet, so a message can be scheduled to a
    // lead who's never been contacted on this channel.
    const recipientOptions: Array<{
      id: string;
      name: string;
      sub: string;
      badgeLabel: string;
      badgeColor: string;
    }> = [
      ...conversations.map((c) => ({
        id: c.id,
        name: c.contactDisplayName || displayContact(c.contactValue),
        sub: c.contactDisplayName && c.contactDisplayName !== displayContact(c.contactValue) ? displayContact(c.contactValue) : '',
        badgeLabel: CHANNEL_BADGE[c.channelKind]?.label || c.channelKind,
        badgeColor: CHANNEL_BADGE[c.channelKind]?.color || '#999',
      })),
      ...leadsWithoutConversation.map((l) => ({
        id: `lead:${l.id}`,
        name: l.name || displayContact(l.phone),
        sub: l.name ? displayContact(l.phone) : '',
        badgeLabel: 'Lead',
        badgeColor: '#64748b',
      })),
    ];

    if (manualActionsSubTab === 'broadcasts') {
      return (
        <div className="flex-1 overflow-hidden flex flex-col">
          <BroadcastsPanel studioId={studioId} />
        </div>
      );
    }

    return (
      <div className="flex-1 overflow-hidden flex flex-col p-6 gap-6">
        <div className="flex items-center justify-end shrink-0">
          <div className="flex items-center gap-2">
            {jobs.some((j) => j.status === 'dead') && (
              <button
                onClick={handleRetryAllBlocked}
                disabled={retryingAllBlocked}
                title="Retries every blocked message now. A message still over today's WhatsApp daily limit will go blocked again until the limit resets or is raised."
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-500/10 text-xs font-bold text-red-600 border border-red-300/30 hover:bg-red-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed dark:text-red-400 dark:border-red-500/20"
              >
                <RotateCw className={cn('h-3.5 w-3.5', retryingAllBlocked && 'animate-spin')} />
                {retryingAllBlocked ? 'Retrying…' : `Retry All Blocked (${jobs.filter((j) => j.status === 'dead').length})`}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
          {/* Creator/Edit Form */}
          <div className="lg:col-span-1 p-4 rounded-[22px] border border-violet-200/20 bg-white/20 backdrop-blur-md dark:border-white/5 dark:bg-white/5 shadow-xl space-y-4 overflow-y-auto no-scrollbar" style={{ maxHeight: 'calc(100vh - 10rem)' }}>
            <h4 className="text-xs font-black uppercase tracking-wider text-violet-600 dark:text-violet-400 border-b border-violet-200/20 pb-3 dark:border-white/5">
              {editingJobId ? "Edit Scheduled Message" : "Schedule Message"}
            </h4>

            <form onSubmit={handleSaveJob} className="space-y-4">
              {!editingJobId && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest">Recipients ({selectedJobConvIds.length} selected)</label>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedJobConvIds.length === recipientOptions.length) {
                          setSelectedJobConvIds([]);
                        } else {
                          setSelectedJobConvIds(recipientOptions.map(r => r.id));
                        }
                      }}
                      className="text-[9px] font-bold text-violet-600 dark:text-violet-400 hover:underline"
                    >
                      {selectedJobConvIds.length === recipientOptions.length ? 'Deselect All' : 'Select All'}
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="Search recipients..."
                    value={searchRecipientQuery}
                    onChange={(e) => setSearchRecipientQuery(e.target.value)}
                    className="w-full rounded-xl border border-white/20 bg-white/30 px-3 py-1.5 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-zinc-800 dark:text-zinc-100 focus:outline-none"
                  />
                  <div className="h-36 overflow-y-auto no-scrollbar border border-violet-200/20 rounded-xl bg-white/10 dark:border-white/5 dark:bg-white/5 p-2 space-y-1.5">
                    {recipientOptions
                      .filter(r => {
                        const query = searchRecipientQuery.toLowerCase();
                        return r.name.toLowerCase().includes(query) || r.sub.toLowerCase().includes(query);
                      })
                      .map(r => {
                        const isChecked = selectedJobConvIds.includes(r.id);
                        return (
                          <label key={r.id} className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white/20 dark:hover:bg-white/5 cursor-pointer text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                if (isChecked) {
                                  setSelectedJobConvIds(selectedJobConvIds.filter(id => id !== r.id));
                                } else {
                                  setSelectedJobConvIds([...selectedJobConvIds, r.id]);
                                }
                              }}
                              className="rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                            />
                            <div className="flex-1 truncate">
                              <div>{r.name}</div>
                              <div className="text-[9px] text-zinc-400">{r.sub}</div>
                            </div>
                            <span className="text-[8px] font-bold px-1.5 py-0.5 rounded text-white" style={{ backgroundColor: r.badgeColor }}>
                              {r.badgeLabel}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest">Message Content</label>
                  <div className="ml-auto flex items-center gap-1.5">
                    {/* Template Quick Select */}
                    <select
                      onChange={(e) => {
                        const tpl = templates.find(t => t.id === e.target.value);
                        if (tpl) {
                          setNewJobBody(tpl.body);
                          if (tpl.attachments && tpl.attachments[0]) {
                            setNewJobMediaUrl(tpl.attachments[0].url || '');
                            setNewJobMediaType(tpl.attachments[0].type as any);
                            setNewJobFileName(tpl.attachments[0].name || '');
                          } else {
                            setNewJobMediaUrl('');
                            setNewJobFileName('');
                          }
                        }
                        e.target.value = '';
                      }}
                      className="rounded-lg border border-violet-200/20 bg-white/20 px-2 py-0.5 text-[10px] font-bold text-violet-600 dark:text-violet-400 dark:border-white/5 dark:bg-zinc-800 dark:text-zinc-100 focus:outline-none cursor-pointer"
                    >
                      <option value="">Insert Template...</option>
                      {templates.map(t => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>

                    {/* Trigger Link Quick Select */}
                    <select
                      onChange={(e) => {
                        const link = triggerLinks.find(l => l.id === e.target.value);
                        if (link) {
                          const separator = newJobBody ? (newJobBody.endsWith(' ') ? '' : ' ') : '';
                          setNewJobBody(prev => prev + separator + link.url);
                        }
                        e.target.value = '';
                      }}
                      className="rounded-lg border border-violet-200/20 bg-white/20 px-2 py-0.5 text-[10px] font-bold text-violet-600 dark:text-violet-400 dark:border-white/5 dark:bg-zinc-800 dark:text-zinc-100 focus:outline-none cursor-pointer"
                    >
                      <option value="">Insert Link...</option>
                      {triggerLinks.map(l => (
                        <option key={l.id} value={l.id}>{l.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <textarea
                  required={!newJobMediaUrl}
                  rows={4}
                  value={newJobBody}
                  onChange={(e) => setNewJobBody(e.target.value)}
                  placeholder="Type your automated message..."
                  className="w-full rounded-xl border border-white/20 bg-white/30 px-3.5 py-2.5 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-white/5 dark:text-zinc-100 focus:outline-none resize-none"
                />
              </div>

              {/* Media Attachment Upload/URL */}
              <div className="space-y-2">
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest">Media Attachment (Optional)</label>
                <input
                  type="file"
                  ref={jobFileInputRef}
                  className="hidden"
                  onChange={handleJobFileSelect}
                />
                
                {/* Upload Button & Preview */}
                {newJobMediaUrl ? (
                  <div className="relative rounded-xl overflow-hidden border border-violet-400/40 p-2 bg-white/40 dark:bg-white/5 flex items-center justify-between gap-3">
                    {newJobMediaType === 'image' ? (
                      <img src={newJobMediaUrl} alt="Scheduled preview" className="w-12 h-12 object-cover rounded-lg" />
                    ) : newJobMediaType === 'video' ? (
                      <video src={newJobMediaUrl} className="w-12 h-12 object-cover rounded-lg" muted />
                    ) : (
                      <FileText className="w-8 h-8 text-violet-500 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-bold text-zinc-700 dark:text-zinc-300 truncate">
                        {newJobFileName || "Attached Media"}
                      </p>
                      <p className="text-[9px] text-zinc-400 capitalize font-medium">{newJobMediaType}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setNewJobMediaUrl(''); setNewJobFileName(''); }}
                      className="p-1 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-500 transition-all"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => jobFileInputRef.current?.click()}
                      disabled={uploadingJobMedia}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-dashed border-violet-300 hover:bg-white/40 text-violet-600 text-xs font-bold transition-all dark:border-violet-500/30 dark:text-violet-400"
                    >
                      {uploadingJobMedia ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading...
                        </>
                      ) : (
                        <>
                          <Paperclip className="h-3.5 w-3.5" /> Upload File
                        </>
                      )}
                    </button>
                    
                    <input
                      type="text"
                      value={newJobMediaUrl}
                      onChange={(e) => {
                        setNewJobMediaUrl(e.target.value);
                        setNewJobFileName(e.target.value.split('/').pop() || '');
                        if (e.target.value.match(/\.(mp4|webm|ogg|mov)$/i)) setNewJobMediaType('video');
                        else if (e.target.value.match(/\.(jpg|jpeg|png|gif|webp)$/i)) setNewJobMediaType('image');
                        else setNewJobMediaType('document');
                      }}
                      placeholder="Or paste media URL..."
                      className="flex-[2] rounded-xl border border-white/20 bg-white/30 px-3 py-2 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-white/5 dark:text-zinc-100 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">Scheduled For (Optional)</label>
                <input
                  type="datetime-local"
                  value={newJobSchedTime}
                  onChange={(e) => setNewJobSchedTime(e.target.value)}
                  className="w-full rounded-xl border border-white/20 bg-white/30 px-3.5 py-2 text-xs font-semibold text-zinc-900 dark:border-white/5 dark:bg-zinc-800 dark:text-zinc-100 focus:outline-none"
                />
                <span className="text-[8px] text-zinc-400 block mt-1">Leave empty to dispatch as soon as possible.</span>
              </div>

              <button
                type="submit"
                disabled={schedulingInProgress || uploadingJobMedia}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-brand-500 to-violet-500 text-[10px] font-black uppercase tracking-widest text-white shadow-lg hover:shadow-brand-500/30 transition-all hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {schedulingInProgress ? "Scheduling..." : (editingJobId ? "Update Message" : "Schedule Message")}
              </button>
              {editingJobId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingJobId(null);
                    setNewJobBody('');
                    setNewJobSchedTime('');
                    setNewJobMediaUrl('');
                    setNewJobFileName('');
                  }}
                  className="w-full mt-2 py-2.5 rounded-xl border border-zinc-200 bg-white/20 text-[10px] font-black uppercase tracking-widest text-zinc-600 dark:text-zinc-400 hover:bg-white/40 dark:border-white/5 dark:bg-white/5 transition-all"
                >
                  Cancel Edit
                </button>
              )}
            </form>
          </div>

          {/* List of pending automated messages */}
          <div
            onScroll={(e) => {
              const t = e.currentTarget;
              if (t.scrollHeight - t.scrollTop <= t.clientHeight + 20) {
                setTabVisibleJobsCount(prev => prev + 5);
              }
            }}
            className="lg:col-span-2 space-y-3 lg:overflow-y-auto no-scrollbar lg:h-full lg:pr-2"
          >
            {loadingJobs ? (
              <div className="flex justify-center py-12">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
              </div>
            ) : jobs.length === 0 ? (
              <div className="text-center py-16 bg-white/20 rounded-[22px] border border-violet-200/20 backdrop-blur-md p-8 dark:bg-white/5 dark:border-white/5">
                <Clock className="h-10 w-10 mx-auto text-violet-400/60 mb-3" />
                <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">No scheduled messages</p>
                <p className="text-xs text-zinc-400 mt-1">There are no pending outbound follow-up messages in the queue.</p>
              </div>
            ) : (
              <>
              <div className="overflow-hidden rounded-[22px] border border-violet-200/20 bg-white/20 backdrop-blur-md dark:border-white/5 dark:bg-white/5 shadow-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-violet-200/20 bg-violet-100/10 dark:border-white/5 text-[10px] font-black uppercase tracking-widest text-zinc-400">
                      <th className="p-4">Recipient</th>
                      <th className="p-4">Channel</th>
                      <th className="p-4">Message Preview</th>
                      <th className="p-4">Scheduled For</th>
                      <th className="p-4">Status</th>
                      <th className="p-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-violet-200/10 dark:divide-white/5 text-xs">
                    {jobs.slice(0, tabVisibleJobsCount).map((job) => (
                      <tr key={job.id} className="hover:bg-white/30 dark:hover:bg-white/5 transition-colors">
                        <td className="p-4 font-bold text-zinc-800 dark:text-zinc-200">
                          <div>{job.contactDisplayName}</div>
                          <div className="text-[10px] text-zinc-400 font-medium">{job.contactValue}</div>
                        </td>
                        <td className="p-4">
                          <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold text-white" style={{ backgroundColor: CHANNEL_BADGE[job.channelKind]?.color || '#999' }}>
                            {CHANNEL_BADGE[job.channelKind]?.label || job.channelKind}
                          </span>
                        </td>
                        <td className="p-4 text-zinc-600 dark:text-zinc-400 font-medium max-w-xs">
                          <div className="whitespace-pre-wrap leading-relaxed">{job.body}</div>
                          {job.attachments && job.attachments.length > 0 && job.attachments[0] && (() => {
                            const att = job.attachments[0];
                            const filename = (att.url || '').split('/').pop() || '';
                            return (
                              <div className="mt-2 flex flex-col gap-1.5">
                                <div className="flex items-center gap-1 text-[9px] text-violet-500 font-bold bg-violet-500/10 px-2 py-1 rounded-lg w-max">
                                  <Paperclip className="h-3 w-3 shrink-0" /> Media ({att.type}): {filename}
                                </div>
                                {att.type === 'image' && (
                                  <img src={att.url} alt="Attachment" className="max-w-[120px] max-h-[80px] object-cover rounded-lg border border-violet-200/20" />
                                )}
                                {att.type === 'video' && (
                                  <video src={att.url} className="max-w-[120px] max-h-[80px] object-cover rounded-lg border border-violet-200/20" muted controls />
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="p-4 font-semibold text-zinc-500 dark:text-zinc-400">{new Date(job.scheduledFor).toLocaleString()}</td>
                        <td className="p-4">
                          {job.status === 'dead' ? (
                            <div>
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold text-white bg-red-500">
                                Blocked
                              </span>
                              <div className="text-[10px] text-red-500/80 font-semibold mt-1 max-w-[160px]">
                                {jobFailureReason(job.lastError)}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold text-white bg-violet-400">
                                Scheduled
                              </span>
                              {job.lastError && job.attempts > 0 && (
                                <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-1 max-w-[160px]">
                                  Retrying: {jobFailureReason(job.lastError)}
                                </div>
                              )}
                            </div>
                          )}
                          <div className="text-[10px] text-zinc-400 font-medium mt-1">{job.attempts} attempt{job.attempts === 1 ? '' : 's'}</div>
                        </td>
                        <td className="p-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            onClick={() => {
                              setEditingJobId(job.id.toString());
                              setNewJobBody(job.body);
                              if (job.scheduledFor) {
                                const d = new Date(job.scheduledFor);
                                const tzoffset = d.getTimezoneOffset() * 60000;
                                const localISOTime = (new Date(d.getTime() - tzoffset)).toISOString().slice(0, 16);
                                setNewJobSchedTime(localISOTime);
                              } else {
                                setNewJobSchedTime('');
                              }
                              setNewJobConvId(job.conversationId);
                              if (job.attachments && job.attachments.length > 0 && job.attachments[0]) {
                                setNewJobMediaUrl(job.attachments[0].url || '');
                                setNewJobMediaType(job.attachments[0].type as any);
                                setNewJobFileName(job.attachments[0].name || '');
                              } else {
                                setNewJobMediaUrl('');
                                setNewJobFileName('');
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 text-[10px] font-bold text-white hover:bg-violet-600 shadow-md hover:scale-105 transition-all"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          <button
                            onClick={() => handleTriggerJob(job.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-[10px] font-bold text-white hover:bg-emerald-600 shadow-md hover:scale-105 transition-all"
                          >
                            <Play className="h-3 w-3" /> {job.status === 'dead' ? 'Retry' : 'Send Now'}
                          </button>
                          <button
                            onClick={() => handleCancelJob(job.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500 text-[10px] font-bold text-white hover:bg-red-600 shadow-md hover:scale-105 transition-all"
                          >
                            <Trash2 className="h-3 w-3" /> Cancel
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {jobs.length > tabVisibleJobsCount && (
                <div className="text-center text-xs font-bold text-violet-400/70 py-4">
                  Scroll down to load more scheduled messages (Showing {tabVisibleJobsCount} of {jobs.length})
                </div>
              )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  function renderSnippets() {
    return (
      <div className="flex-1 overflow-hidden flex flex-col p-6 gap-6">
        <div className="flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-lg font-black text-zinc-900 dark:text-white">Message Snippets &amp; Templates</h3>
            <p className="text-xs font-semibold text-zinc-400 dark:text-zinc-500 uppercase tracking-widest mt-1">Predefined responses and AI builders</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
          {/* Creator Form */}
          <div className="lg:col-span-1 p-5 rounded-[22px] border border-violet-200/20 bg-white/20 backdrop-blur-md dark:border-white/5 dark:bg-white/5 space-y-4 shadow-xl lg:overflow-y-auto no-scrollbar h-fit">
            <div className="flex items-center justify-between border-b border-violet-200/20 pb-3 dark:border-white/5">
              <h4 className="text-xs font-black uppercase tracking-wider text-violet-600 dark:text-violet-400">
                {editingTemplateId ? "Edit Template" : "Create Template"}
              </h4>
              <button
                type="button"
                onClick={() => setShowAiModal(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-brand-500 text-[9px] font-black text-white uppercase tracking-widest shadow-md hover:scale-105 transition-all"
              >
                <Sparkles className="h-3 w-3" /> Write with AI
              </button>
            </div>

            <form onSubmit={handleCreateTemplate} className="space-y-4">
              <div>
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">Template Name</label>
                <input
                  type="text"
                  required
                  value={newTplName}
                  onChange={(e) => setNewTplName(e.target.value)}
                  placeholder="e.g. Trial Invite"
                  className="w-full rounded-xl border border-white/20 bg-white/30 px-3.5 py-2 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-white/5 dark:text-zinc-100 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">Template Body (Use {"{{contact.first_name}}"})</label>
                <textarea
                  required
                  rows={4}
                  value={newTplBody}
                  onChange={(e) => setNewTplBody(e.target.value)}
                  placeholder="Hi {{contact.first_name}}, we'd love to invite you..."
                  className="w-full rounded-xl border border-white/20 bg-white/30 px-3.5 py-2 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-white/5 dark:text-zinc-100 resize-none focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">Template Media / File (Optional)</label>
                <input
                  ref={tplFileInputRef}
                  type="file"
                  accept="image/*,video/*,.pdf,.doc,.docx"
                  className="hidden"
                  onChange={handleTplFileSelect}
                />
                
                {/* Upload Button & Preview */}
                {newTplMediaUrl ? (
                  <div className="relative rounded-xl overflow-hidden border border-violet-400/40 p-2 bg-white/40 dark:bg-white/5 flex items-center justify-between gap-3">
                    {newTplMediaType === 'image' ? (
                      <img src={newTplMediaUrl} alt="Template preview" className="w-12 h-12 object-cover rounded-lg" />
                    ) : newTplMediaType === 'video' ? (
                      <video src={newTplMediaUrl} className="w-12 h-12 object-cover rounded-lg" muted />
                    ) : (
                      <FileText className="w-8 h-8 text-violet-500 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-bold text-zinc-700 dark:text-zinc-300 truncate">
                        {newTplFileName || "Attached Media"}
                      </p>
                      <p className="text-[9px] text-zinc-400 capitalize font-medium">{newTplMediaType}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setNewTplMediaUrl(''); setNewTplFileName(''); }}
                      className="p-1 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-500 transition-all"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => tplFileInputRef.current?.click()}
                      disabled={uploadingTplMedia}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-dashed border-violet-300 hover:bg-white/40 text-violet-600 text-xs font-bold transition-all dark:border-violet-500/30 dark:text-violet-400"
                    >
                      {uploadingTplMedia ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading...
                        </>
                      ) : (
                        <>
                          <Paperclip className="h-3.5 w-3.5" /> Upload File
                        </>
                      )}
                    </button>
                    
                    <input
                      type="text"
                      value={newTplMediaUrl}
                      onChange={(e) => {
                        setNewTplMediaUrl(e.target.value);
                        setNewTplFileName(e.target.value.split('/').pop() || '');
                        if (e.target.value.match(/\.(mp4|webm|ogg|mov)$/i)) setNewTplMediaType('video');
                        else if (e.target.value.match(/\.(jpg|jpeg|png|gif|webp)$/i)) setNewTplMediaType('image');
                        else setNewTplMediaType('document');
                      }}
                      placeholder="Or paste media URL..."
                      className="flex-[2] rounded-xl border border-white/20 bg-white/30 px-3 py-2 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-white/5 dark:text-zinc-100 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">Available Channels</label>
                <div className="flex flex-wrap gap-2 mt-1">
                  {(['whatsapp_meta', 'instagram_meta', 'messenger_meta', 'sms'] as const).map((kind) => {
                    const isSelected = newTplChannels.includes(kind);
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setNewTplChannels(newTplChannels.filter(c => c !== kind));
                          } else {
                            setNewTplChannels([...newTplChannels, kind]);
                          }
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all",
                          isSelected
                            ? "bg-violet-500 text-white shadow-sm"
                            : "bg-white/30 text-zinc-500 border border-violet-200/20 dark:bg-white/5 dark:text-zinc-400 dark:border-white/5"
                        )}
                      >
                        {CHANNEL_BADGE[kind].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-brand-500 to-violet-500 text-[10px] font-black uppercase tracking-widest text-white shadow-lg hover:shadow-brand-500/30 transition-all hover:-translate-y-0.5"
              >
                {editingTemplateId ? "Update Template" : "Save Template"}
              </button>
              {editingTemplateId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTemplateId(null);
                    setNewTplName('');
                    setNewTplBody('');
                    setNewTplMediaUrl('');
                    setNewTplFileName('');
                  }}
                  className="w-full mt-2 py-2.5 rounded-xl border border-zinc-200 bg-white/20 text-[10px] font-black uppercase tracking-widest text-zinc-600 dark:text-zinc-400 hover:bg-white/40 dark:border-white/5 dark:bg-white/5 transition-all"
                >
                  Cancel Edit
                </button>
              )}
            </form>
          </div>

          {/* List of Templates */}
          <div
            onScroll={(e) => {
              const t = e.currentTarget;
              if (t.scrollHeight - t.scrollTop <= t.clientHeight + 20) {
                setTabVisibleTemplatesCount(prev => prev + 5);
              }
            }}
            className="lg:col-span-2 space-y-3 lg:overflow-y-auto no-scrollbar lg:h-full lg:pr-2"
          >
            {loadingTemplates ? (
              <div className="flex justify-center py-12">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
              </div>
            ) : templates.length === 0 ? (
              <div className="text-center py-16 bg-white/20 rounded-[22px] border border-violet-200/20 backdrop-blur-md p-8 dark:bg-white/5 dark:border-white/5">
                <FileText className="h-10 w-10 mx-auto text-violet-400/60 mb-3" />
                <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">No message templates</p>
                <p className="text-xs text-zinc-400 mt-1">Create your first template manually or using the AI assistant.</p>
              </div>
            ) : (
              <>
                {templates.slice(0, tabVisibleTemplatesCount).map((tpl) => (
                  <div key={tpl.id} className="p-4 rounded-[22px] border border-violet-200/20 bg-white/20 backdrop-blur-md dark:border-white/5 dark:bg-white/5 shadow-lg flex flex-col justify-between md:flex-row md:items-start gap-4">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-xs font-black text-zinc-900 dark:text-white">{tpl.name}</h4>
                        <div className="flex gap-1">
                          {tpl.channelKinds.map((k) => (
                            <span key={k} className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase text-white" style={{ backgroundColor: CHANNEL_BADGE[k as ChannelKind]?.color || '#999' }}>
                              {CHANNEL_BADGE[k as ChannelKind]?.label}
                            </span>
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 font-medium whitespace-pre-wrap leading-relaxed">{tpl.body}</p>
                      {tpl.attachments && tpl.attachments.length > 0 && tpl.attachments[0] && (() => {
                        const att = tpl.attachments[0];
                        const filename = (att.url || '').split('/').pop() || '';
                        return (
                          <div className="mt-2 flex flex-col gap-1.5">
                            <div className="flex items-center gap-1 text-[9px] text-violet-500 font-bold bg-violet-500/10 px-2 py-1 rounded-lg w-max">
                              <Paperclip className="h-3 w-3 shrink-0" /> Media ({att.type}): {filename}
                            </div>
                            {att.type === 'image' && (
                              <img src={att.url} alt="Attachment" className="max-w-[120px] max-h-[80px] object-cover rounded-lg border border-violet-200/20" />
                            )}
                            {att.type === 'video' && (
                              <video src={att.url} className="max-w-[120px] max-h-[80px] object-cover rounded-lg border border-violet-200/20" muted controls />
                            )}
                          </div>
                        );
                      })()}
                    </div>
                    <div className="flex gap-2 self-end md:self-start">
                      <button
                        onClick={() => {
                          setEditingTemplateId(tpl.id);
                          setNewTplName(tpl.name);
                          setNewTplBody(tpl.body);
                          setNewTplChannels(tpl.channelKinds);
                          if (tpl.attachments && tpl.attachments.length > 0 && tpl.attachments[0]) {
                            setNewTplMediaUrl(tpl.attachments[0].url || '');
                            setNewTplMediaType(tpl.attachments[0].type as 'image'|'video'|'document' || 'image');
                            setNewTplFileName((tpl.attachments[0].url || '').split('/').pop() || '');
                          } else {
                            setNewTplMediaUrl('');
                            setNewTplFileName('');
                          }
                        }}
                        className="p-2 rounded-xl bg-violet-500/10 hover:bg-violet-500 text-violet-500 hover:text-white transition-all scale-95 hover:scale-100"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-white transition-all scale-95 hover:scale-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
                {templates.length > tabVisibleTemplatesCount && (
                  <div className="text-center text-xs font-bold text-violet-400/70 py-4">
                    Scroll down to load more templates (Showing {tabVisibleTemplatesCount} of {templates.length})
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* AI Helper Modal */}
        {showAiModal && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 backdrop-blur-sm p-4">
            <div className="w-full max-w-md p-6 rounded-[28px] border border-violet-200/30 bg-white shadow-2xl dark:border-white/5 dark:bg-neutral-900 space-y-4">
              <div className="flex items-center justify-between border-b border-violet-200/20 pb-3 dark:border-white/5">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-brand-500" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-zinc-900 dark:text-white">AI Content Generator</h3>
                </div>
                <button onClick={() => setShowAiModal(false)} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-neutral-800 text-zinc-400">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">What is this message about?</label>
                  <textarea
                    rows={3}
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="e.g. Write a friendly follow-up reminding the customer of a pricing discount on membership plan"
                    className="w-full rounded-xl border border-zinc-200 bg-transparent px-3.5 py-2.5 text-xs font-medium text-zinc-900 placeholder:text-zinc-400 dark:border-neutral-800 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500/15"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => setShowAiModal(false)}
                    className="flex-1 py-2.5 rounded-xl border border-zinc-200 text-[10px] font-black uppercase tracking-wider text-zinc-500 hover:bg-zinc-50 transition-all dark:border-neutral-800 dark:text-zinc-400 dark:hover:bg-neutral-800"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleAiGenerate}
                    disabled={!aiPrompt.trim() || generatingAi}
                    className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-brand-500 to-violet-500 text-[10px] font-black uppercase tracking-wider text-white shadow-lg shadow-brand-500/25 hover:scale-[1.02] transition-all disabled:opacity-40"
                  >
                    {generatingAi ? "Generating..." : "Generate Draft"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderTriggerLinks() {
    return (
      <div className="flex-1 overflow-hidden flex flex-col p-6 gap-6">
        <div className="flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-lg font-black text-zinc-900 dark:text-white">Trigger Links</h3>
            <p className="text-xs font-semibold text-zinc-400 dark:text-zinc-500 uppercase tracking-widest mt-1">Short urls that track user clicks</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
          {/* Creator Form */}
          <div className="lg:col-span-1 p-5 rounded-[22px] border border-violet-200/20 bg-white/20 backdrop-blur-md dark:border-white/5 dark:bg-white/5 space-y-4 shadow-xl lg:overflow-y-auto no-scrollbar h-fit">
            <h4 className="text-xs font-black uppercase tracking-wider text-violet-600 dark:text-violet-400 border-b border-violet-200/20 pb-3 dark:border-white/5">
              {editingLinkId ? "Edit Link" : "Create Link"}
            </h4>

            <form onSubmit={handleCreateTriggerLink} className="space-y-4">
              <div>
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">Link Name</label>
                <input
                  type="text"
                  required
                  value={newLinkName}
                  onChange={(e) => setNewLinkName(e.target.value)}
                  placeholder="e.g. Booking Portal"
                  className="w-full rounded-xl border border-white/20 bg-white/30 px-3.5 py-2 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-white/5 dark:text-zinc-100 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1.5">Destination URL</label>
                <input
                  type="url"
                  required
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  placeholder="https://calendly.com/your-studio"
                  className="w-full rounded-xl border border-white/20 bg-white/30 px-3.5 py-2 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 dark:border-white/5 dark:bg-white/5 dark:text-zinc-100 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-brand-500 to-violet-500 text-[10px] font-black uppercase tracking-widest text-white shadow-lg hover:shadow-brand-500/30 transition-all hover:-translate-y-0.5"
              >
                {editingLinkId ? "Update Link" : "Create Link"}
              </button>
              {editingLinkId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLinkId(null);
                    setNewLinkName('');
                    setNewLinkUrl('');
                  }}
                  className="w-full mt-2 py-2.5 rounded-xl border border-zinc-200 bg-white/20 text-[10px] font-black uppercase tracking-widest text-zinc-600 dark:text-zinc-400 hover:bg-white/40 dark:border-white/5 dark:bg-white/5 transition-all"
                >
                  Cancel Edit
                </button>
              )}
            </form>
          </div>

          {/* List of Links */}
          <div
            onScroll={(e) => {
              const t = e.currentTarget;
              if (t.scrollHeight - t.scrollTop <= t.clientHeight + 20) {
                setTabVisibleLinksCount(prev => prev + 5);
              }
            }}
            className="lg:col-span-2 space-y-3 lg:overflow-y-auto no-scrollbar lg:h-full lg:pr-2"
          >
            {loadingLinks ? (
              <div className="flex justify-center py-12">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
              </div>
            ) : triggerLinks.length === 0 ? (
              <div className="text-center py-16 bg-white/20 rounded-[22px] border border-violet-200/20 backdrop-blur-md p-8 dark:bg-white/5 dark:border-white/5">
                <LinkIcon className="h-10 w-10 mx-auto text-violet-400/60 mb-3" />
                <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">No trigger links</p>
                <p className="text-xs text-zinc-400 mt-1">Short URLs let you track clicks when they are clicked by customers.</p>
              </div>
            ) : (
              <>
                {triggerLinks.slice(0, tabVisibleLinksCount).map((link) => {
                  const shortLink = `http://localhost:8080/api/v1/links/${link.id}`;
                  return (
                    <div key={link.id} className="p-4 rounded-[22px] border border-violet-200/20 bg-white/20 backdrop-blur-md dark:border-white/5 dark:bg-white/5 shadow-lg flex flex-col justify-between md:flex-row md:items-start gap-4">
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-4">
                          <h4 className="text-xs font-black text-zinc-900 dark:text-white truncate">{link.name}</h4>
                          <div className="flex items-center gap-1.5 bg-violet-500/10 px-2.5 py-1 rounded-full text-violet-600 dark:text-violet-400 text-[9px] font-black uppercase tracking-wider">
                            Clicks: {link.clicks}
                          </div>
                        </div>
                        <div className="text-xs space-y-1">
                          <div className="text-zinc-400 truncate">
                            Destination: <a href={link.url} target="_blank" rel="noreferrer" className="text-violet-500 font-semibold hover:underline">{link.url}</a>
                          </div>
                          <div className="text-zinc-400 truncate flex items-center gap-1.5 flex-wrap">
                            Tracked Link: <span className="font-semibold text-zinc-700 dark:text-zinc-200">{shortLink}</span>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(shortLink);
                                alert('Link copied to clipboard!');
                              }}
                              className="text-[9px] font-black uppercase tracking-widest text-violet-500 hover:text-violet-600 ml-1.5 bg-white/40 dark:bg-white/5 px-2 py-0.5 rounded border border-violet-200/10"
                            >
                              Copy
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-2 self-end md:self-start">
                        <button
                          onClick={() => {
                            setEditingLinkId(link.id);
                            setNewLinkName(link.name);
                            setNewLinkUrl(link.url);
                          }}
                          className="p-2 rounded-xl bg-violet-500/10 hover:bg-violet-500 text-violet-500 hover:text-white transition-all scale-95 hover:scale-100"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteTriggerLink(link.id)}
                          className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-white transition-all scale-95 hover:scale-100"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {triggerLinks.length > tabVisibleLinksCount && (
                  <div className="text-center text-xs font-bold text-violet-400/70 py-4">
                    Scroll down to load more links (Showing {tabVisibleLinksCount} of {triggerLinks.length})
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }
}

// ────────────────────────────────────────────────────────────────

function ChannelAvatar({ name, active }: { kind: ChannelKind; name: string; active?: boolean; hideBadgeOnMobile?: boolean }) {
  return (
    <span className="relative shrink-0">
      <span
        className={cn(
          "grid h-11 w-11 place-items-center rounded-full text-sm font-black text-white shadow-lg transition-transform group-hover:scale-105",
          active ? "bg-white/25 backdrop-blur-md" : "ring-3 ring-white/30 dark:ring-white/10"
        )}
        style={!active ? { background: avatarColor(name) } : undefined}
        aria-hidden
      >
        {brandInitials(name)}
      </span>
    </span>
  );
}

function MessageBubble({ msg, canDelete, onDelete }: { msg: Message; canDelete?: boolean; onDelete?: () => void }) {
  const { isGlass } = useTheme();
  const isOutbound = msg.direction === 'outbound';
  const sourceTag = sourceTagFor(msg.sourceKind);
  const senderLabel = isOutbound ? 'You' : msg.senderName || 'Contact';
  const showDelete = canDelete && isOutbound && !msg.deletedAt && onDelete;

  const handleDelete = () => {
    if (!confirm('Delete this message for everyone? This cannot be undone and only works within WhatsApp\'s own time window.')) return;
    onDelete?.();
  };

  return (
    <li className={cn('group flex flex-col gap-0.5 animate-in', isOutbound ? 'items-end' : 'items-start')}>
      {/* Sender label — in a group chat this is the specific member who sent
          this message, not the group's own name */}
      <span className="px-1 text-[9px] font-black uppercase tracking-wider text-zinc-400">
        {senderLabel}
      </span>
      <div
        className={cn(
          'relative max-w-[85%] px-3 py-2 text-xs shadow-sm transition-all duration-200 sm:max-w-[70%] rounded-2xl',
          isGlass && 'backdrop-blur-xl',
          msg.deletedAt
            ? 'italic text-zinc-400 dark:text-zinc-500'
            : isOutbound
            ? 'text-[var(--text-primary)]'
            : !isGlass && 'bg-[var(--bg-card)] border border-[var(--border-default)] text-[var(--text-primary)]',
        )}
        style={
          msg.deletedAt
            ? { background: isGlass ? 'color-mix(in srgb, var(--text-secondary) 10%, transparent)' : 'color-mix(in srgb, var(--text-secondary) 10%, var(--bg-card))' }
            : isOutbound
            ? { background: isGlass ? 'color-mix(in srgb, var(--accent, #7c3aed) 28%, transparent)' : 'color-mix(in srgb, var(--accent, #7c3aed) 16%, var(--bg-card))' }
            : isGlass
            ? { background: 'var(--glass-fill-strong)' }
            : undefined
        }
      >
        {/* Absolutely positioned relative to the bubble (not a flex sibling)
            so it can never affect the bubble's own width — a flex row
            wrapping the bubble previously made its max-w-[%] resolve
            against the whole message list instead of its own content,
            leaving a large gap between the icon and a short bubble. */}
        {showDelete && (
          <button
            type="button"
            onClick={handleDelete}
            title="Delete for everyone"
            className="absolute right-full top-1/2 mr-1.5 -translate-y-1/2 shrink-0 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:text-rose-500 group-hover:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
        {sourceTag && !msg.deletedAt && (
          <div className="mb-1 text-[9px] font-black uppercase tracking-widest opacity-50">
            {sourceTag}
          </div>
        )}
        {msg.deletedAt ? (
          <div className="font-medium leading-relaxed">This message was deleted</div>
        ) : (
          <div className="whitespace-pre-wrap font-medium leading-relaxed">{msg.body}</div>
        )}

        {!msg.deletedAt && msg.attachments && msg.attachments.length > 0 && msg.attachments[0] && (() => {
          const att = msg.attachments[0]!;
          const type = att.type || 'image';
          return (
            <div className="mt-2 rounded overflow-hidden border border-zinc-200 dark:border-zinc-700">
              {type === 'video' ? (
                <video src={att.url} controls className="max-h-52 w-full object-cover rounded" />
              ) : type === 'document' ? (
                <a
                  href={att.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-3 py-3 bg-zinc-100 dark:bg-zinc-800 rounded text-[10px] font-bold hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-all"
                >
                  <span className="text-xl">📎</span>
                  <span className="truncate">{att.url?.split('/').pop()}</span>
                </a>
              ) : (
                <img
                  src={att.url}
                  alt="Attached media"
                  className="max-h-52 w-full object-cover cursor-pointer rounded"
                  onClick={() => window.open(att.url, '_blank')}
                />
              )}
            </div>
          );
        })()}

        <div className={cn(
          'mt-1.5 flex items-center justify-end gap-1.5 text-[9px] font-bold',
          isOutbound ? 'text-slate-400 dark:text-slate-400' : 'text-zinc-400',
        )}>
          <span suppressHydrationWarning>{formatTime(msg.sentAt)}</span>
          {isOutbound && <StatusTick status={msg.status} />}
        </div>
      </div>
    </li>
  );
}

function StatusTick({ status }: { status: Message['status'] }) {
  switch (status) {
    case 'pending': return <span className="animate-pulse">···</span>;
    case 'sent': return <Check className="h-3 w-3" />;
    case 'delivered': return <div className="flex -space-x-1.5"><Check className="h-3 w-3" /><Check className="h-3 w-3" /></div>;
    case 'read': return <div className="flex -space-x-1.5 text-sky-300"><Check className="h-3 w-3" /><Check className="h-3 w-3" /></div>;
    case 'failed': return <span className="text-red-400 font-bold">!</span>;
    default: return null;
  }
}

function sourceTagFor(s: SourceKind): string | null {
  switch (s) {
    case 'automation':
      return 'Automation';
    case 'ai':
      return 'AI';
    default:
      return null;
  }
}

function channelLabel(k: ChannelKind): string {
  switch (k) {
    case 'whatsapp_meta':  return 'WhatsApp';
    case 'whatsapp_web':   return 'WhatsApp';
    case 'instagram_meta': return 'Instagram';
    case 'messenger_meta': return 'Messenger';
    case 'x_dm':           return 'X DM';
    case 'sms':            return 'SMS';
    case 'google_ads':     return 'Google Ads';
    case 'telegram':       return 'Telegram';
    case 'telegram_mtproto': return 'Telegram';
    case 'email_smtp':       return 'Email';
  }
}

const AVATAR_PALETTE = [
  '#0ea5e9', '#6366f1', '#7c3aed', '#a855f7', '#ec4899',
  '#f43f5e', '#f97316', '#eab308', '#22c55e', '#14b8a6',
];

function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = ((h << 5) - h + seed.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length]!;
}

export type _DirectionAlias = Direction;
