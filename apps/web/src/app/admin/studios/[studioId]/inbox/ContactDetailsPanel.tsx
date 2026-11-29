'use client';

import { useEffect, useState, useCallback } from 'react';
import { User, Loader2, Plus, X, Globe, Mail, Phone, Shield, FileText, Check, Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { Tabs } from '@/components/ui/Tabs';
import { Textarea } from '@/components/ui/Textarea';
import { TextField } from '@/components/ui/Field';
import { brandInitials } from '@/lib/color';
import { ApiError, api } from '@/lib/api';
import type { Conversation, Lead } from '@/lib/types';
import { LEAD_STATUS_LABELS } from '@/lib/types';

// Strip @c.us / @lid / @s.whatsapp.net suffixes from WA chat IDs for display
// — mirrors InboxLive.tsx's displayContact, kept local since this panel has
// no shared import surface with it.
function displayContact(value: string): string {
  return value ? value.replace(/@[^@]+$/, '') : value;
}

function getLeadStatusStyles(status: string): string {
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

// Same statuses as getLeadStatusStyles, mapped onto the shared Badge tones (semantic colours only).
function getLeadStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'new': return 'info';
    case 'trial_booked': return 'success';
    case 'member': return 'warning';
    case 'dropped': return 'danger';
    default: return 'neutral';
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

export function ContactDetailsPanel({
  studioId,
  conversation,
  onClose,
  onLeadUpdated,
  onAIToggle,
}: {
  studioId: string;
  conversation: Conversation;
  onClose?: () => void;
  onLeadUpdated?: (lead: Lead) => void;
  onAIToggle?: (conversationId: string, enabled: boolean) => void;
}) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(false);
  const [dndSaving, setDndSaving] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(conversation.aiEnabled);
  // Conversation-level DND — for conversations with no linked lead (e.g.
  // imported WhatsApp Web contacts), which have no `lead.dndEnabled` to key
  // off of. See toggleConversationDND / the /conversations/:id/dnd endpoint.
  const [convDndEnabled, setConvDndEnabled] = useState(conversation.dndEnabled);
  const [convDndSaving, setConvDndSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Tabbed view in contact panel (All fields, DND, Actions)
  const [activeSubTab, setActiveSubTab] = useState<'fields' | 'dnd' | 'actions'>('fields');

  // Accordion section & search query
  const [expandedSection, setExpandedSection] = useState<'contact' | 'social' | 'hapana' | null>('contact');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Tag management — persisted on the lead itself (lead.tags), same field
  // the Leads page's editor saves to, rather than browser-local storage.
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  // Team users and Follower state
  const [users, setUsers] = useState<{ id: string; email: string; role: string }[]>([]);
  const [follower, setFollower] = useState('');

  const leadId = conversation.leadId;

  // aiEnabled/convDndEnabled are seeded via useState(conversation.aiEnabled)
  // above, which only runs once on mount — switching to a different
  // conversation just changes props on the same component instance (no
  // remount), so without this the toggles kept showing whatever contact was
  // selected first, regardless of the actual conversation underneath.
  useEffect(() => {
    setAiEnabled(conversation.aiEnabled);
    setConvDndEnabled(conversation.dndEnabled);
  }, [conversation.id, conversation.aiEnabled, conversation.dndEnabled]);

  // Load Lead details
  useEffect(() => {
    setLead(null);
    setError(null);
    if (!leadId) return;
    setLoading(true);
    api<Lead>(`/api/v1/studios/${studioId}/leads/${leadId}`)
      .then((res) => {
        setLead(res);
        const storedFollower = localStorage.getItem(`projectx_lead_follower_${res.id}`);
        setFollower(storedFollower || '');
      })
      .catch((err: any) => setError(err?.message || 'Failed to load contact.'))
      .finally(() => setLoading(false));
  }, [studioId, leadId]);

  // Load studio users
  useEffect(() => {
    if (!studioId) return;
    api<{ users: { id: string; email: string; role: string }[] }>(`/api/v1/studios/${studioId}/users`)
      .then((res) => setUsers(res.users))
      .catch((err) => console.error('Failed to load studio users:', err));
  }, [studioId]);

  const leadTags = lead?.tags ?? [];

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const tag = newTagInput.trim();
    if (tag && !leadTags.includes(tag)) {
      updateLeadField({ tags: [...leadTags, tag] });
    }
    setNewTagInput('');
    setIsAddingTag(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    updateLeadField({ tags: leadTags.filter((t) => t !== tagToRemove) });
  };

  async function updateLeadField(fields: Partial<Lead>) {
    if (!lead) return;
    setError(null);
    const originalLead = { ...lead };
    const updatedLead = { ...lead, ...fields };
    setLead(updatedLead);
    try {
      const updated = await api<Lead>(`/api/v1/studios/${studioId}/leads/${lead.id}`, {
        method: 'PATCH',
        json: fields,
      });
      setLead(updated);
      if (onLeadUpdated) {
        onLeadUpdated(updated);
      }
    } catch (err: any) {
      setLead(originalLead);
      setError(err?.message || 'Failed to update contact details.');
    }
  }

  async function toggleDND() {
    if (!lead || dndSaving) return;
    const nextEnabled = !lead.dndEnabled;
    setDndSaving(true);
    setError(null);
    setLead({ ...lead, dndEnabled: nextEnabled });
    try {
      const updated = await api<Lead>(`/api/v1/studios/${studioId}/leads/${lead.id}/dnd`, {
        method: 'PATCH',
        json: { enabled: nextEnabled },
      });
      setLead(updated);
    } catch (err: any) {
      setLead(lead);
      setError(err?.message || 'Failed to update Do Not Disturb.');
    } finally {
      setDndSaving(false);
    }
  }

  async function toggleConversationDND() {
    if (convDndSaving) return;
    const next = !convDndEnabled;
    setConvDndSaving(true);
    setConvDndEnabled(next);
    try {
      await api(`/api/v1/studios/${studioId}/messaging/conversations/${conversation.id}/dnd`, {
        method: 'POST',
        json: { enabled: next },
      });
    } catch (err: any) {
      setConvDndEnabled(!next);
      setError(err?.message || 'Failed to update Do Not Disturb.');
    } finally {
      setConvDndSaving(false);
    }
  }

  async function toggleAI() {
    if (aiSaving) return;
    const next = !aiEnabled;
    setAiSaving(true);
    setAiEnabled(next);
    try {
      await api(`/api/v1/studios/${studioId}/messaging/conversations/${conversation.id}/ai`, {
        method: 'POST',
        json: { enabled: next },
      });
      // Without this, the parent's conversations list keeps the stale
      // aiEnabled it fetched before this toggle — the next refetch it
      // triggers (SSE message event, tab switch, etc.) hands this
      // component a `conversation` prop back with the OLD value, and the
      // effect above resets the toggle to look like it never saved, even
      // though the POST above succeeded.
      onAIToggle?.(conversation.id, next);
    } catch (err: any) {
      setAiEnabled(!next);
      setError(err?.message || 'Failed to update AI auto-reply.');
    } finally {
      setAiSaving(false);
    }
  }

  // Generate system-derived tags from lead fields
  const systemTags = lead
    ? [
        { label: getLeadStatusLabel(lead.status), tone: getLeadStatusTone(lead.status) },
        lead.fitnessPlan ? { label: lead.fitnessPlan, tone: 'success' } : null,
        lead.source ? { label: `Source: ${lead.source}`, tone: 'info' } : null,
        lead.referrer ? { label: `Referrer: ${lead.referrer}`, tone: 'warning' } : null,
      ].filter(Boolean) as { label: string; tone: BadgeTone }[]
    : [];

  const totalTagsCount = systemTags.length + leadTags.length;

  return (
    <aside
      className="fixed inset-0 z-40 flex w-full flex-col bg-[var(--bg-card)] lg:absolute lg:left-auto lg:z-20 lg:w-80 lg:border-l lg:border-[var(--border-default)] lg:shadow-2xl xl:static xl:z-auto xl:shrink-0 xl:shadow-none"
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-100 px-5 dark:border-white/5">
        <h2 className="text-sm font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
          Contact Details
        </h2>
        <div className="flex items-center gap-2">
          <IconButton label="Close" onClick={onClose}>
            <X />
          </IconButton>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar px-5 py-5">
        {!leadId ? (
          <div className="space-y-6">
            {/* No lead — e.g. an imported WhatsApp Web contact. Still show
                what we actually have (name/number) plus the AI-reply and
                DND controls, both of which work at the conversation level
                and don't require a lead. */}
            <div className="flex items-center gap-4">
              <span
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-site-sand text-[14px] font-medium text-site-ink2"
                aria-hidden
              >
                {brandInitials(conversation.contactDisplayName || displayContact(conversation.contactValue))}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-black text-zinc-800 dark:text-zinc-100">
                  {conversation.contactDisplayName || displayContact(conversation.contactValue)}
                </div>
                {conversation.contactDisplayName && (
                  <div className="truncate text-[13px] font-semibold text-zinc-400">
                    {displayContact(conversation.contactValue)}
                  </div>
                )}
              </div>
            </div>
            <p className="text-[12px] font-semibold text-zinc-400">
              No lead linked to this conversation.
            </p>

            <div className="space-y-2">
              <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/20 p-3 dark:border-white/5 dark:bg-white/5">
                <Switch
                  checked={aiEnabled}
                  onChange={toggleAI}
                  disabled={aiSaving}
                  label={aiEnabled ? 'Turn off AI auto-reply' : 'Turn on AI auto-reply'}
                />
                <div className="min-w-0">
                  <div className="text-[13px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                    AI Auto-Reply
                  </div>
                  <p className="text-[12px] font-semibold leading-snug text-zinc-400">
                    {aiEnabled
                      ? 'AI is actively replying to this contact.'
                      : 'AI is OFF — you reply manually.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/20 p-3 dark:border-white/5 dark:bg-white/5">
                <Switch
                  checked={convDndEnabled}
                  onChange={toggleConversationDND}
                  disabled={convDndSaving}
                  label={convDndEnabled ? 'Turn off Do Not Disturb' : 'Turn on Do Not Disturb'}
                />
                <div className="min-w-0">
                  <div className="text-[13px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                    Do Not Disturb
                  </div>
                  <p className="text-[12px] font-semibold leading-snug text-zinc-400">
                    {convDndEnabled
                      ? 'Automated messages are silenced.'
                      : 'Stops automated follow-ups and AI replies.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : loading ? (
          <div className="grid h-32 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
          </div>
        ) : lead ? (
          <div className="space-y-6">
            {/* Top Identity Block with Circle Avatar */}
            <div className="flex items-center gap-4">
              <span
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-site-sand text-[14px] font-medium text-site-ink2"
                aria-hidden
              >
                {brandInitials(lead.name)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-base font-black text-zinc-900 dark:text-zinc-100">
                    {lead.name}
                  </h3>
                </div>
                {/* Editable Status dropdown */}
                <div className="mt-1 flex items-center">
                  <div className="relative">
                    <select
                      value={lead.status}
                      onChange={(e) => updateLeadField({ status: e.target.value as any })}
                      className={cn(
                        "appearance-none pl-2 pr-5 py-0.5 rounded text-[12px] font-black uppercase tracking-wider border-0 cursor-pointer",
                        getLeadStatusStyles(lead.status)
                      )}
                    >
                      <option value="new">New</option>
                      <option value="contacted">Connected</option>
                      <option value="trial_booked">Trial</option>
                      <option value="member">Member</option>
                      <option value="dropped">Dropped</option>
                      <option value="paused">Paused</option>
                    </select>
                    <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[12px] pointer-events-none opacity-60">▼</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Followers (the owner is chosen in the chat header only) */}
            <div className="border-t border-b border-zinc-100 py-3 dark:border-white/5">
              <div>
                <span className="text-[12px] font-black uppercase tracking-wider text-zinc-400 block mb-1">Followers</span>
                <Select
                  value={follower}
                  onChange={(e) => {
                    setFollower(e.target.value);
                    localStorage.setItem(`projectx_lead_follower_${lead.id}`, e.target.value);
                  }}
                  aria-label="Followers"
                >
                  <option value="">None</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.email}>
                      {u.email}
                    </option>
                  ))}
                  {follower && !users.some(u => u.email === follower) && (
                    <option value={follower}>{follower}</option>
                  )}
                </Select>
              </div>
            </div>

            {/* Tags section matching Grow CRM style */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-black uppercase tracking-[0.1em] text-zinc-400">
                  Tags ({totalTagsCount})
                </span>
                {!isAddingTag && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAddingTag(true)}
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                  >
                    Add
                  </Button>
                )}
              </div>

              {isAddingTag && (
                <form onSubmit={handleAddTag} className="flex items-center gap-1.5 animate-in fade-in duration-200">
                  <Input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    placeholder="New tag..."
                    className="min-w-0 flex-1"
                    autoFocus
                  />
                  <Button type="submit" size="sm">
                    Add
                  </Button>
                  <IconButton label="Cancel" onClick={() => setIsAddingTag(false)}>
                    <X />
                  </IconButton>
                </form>
              )}

              <div className="flex flex-wrap gap-1.5">
                {/* System Tags */}
                {systemTags.map((t, idx) => (
                  <Badge key={`sys-${idx}`} tone={t.tone}>
                    {t.label}
                  </Badge>
                ))}
                {/* Custom User-Added Tags (persisted on lead.tags) */}
                {leadTags.map((tag) => (
                  <Badge key={`custom-${tag}`} tone="neutral">
                    {tag}
                    <button
                      onClick={() => handleRemoveTag(tag)}
                      className="hover:text-rose-500 transition-colors"
                      title="Remove tag"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </Badge>
                ))}
                {totalTagsCount === 0 && (
                  <span className="text-[12px] font-medium text-zinc-400 italic">No tags</span>
                )}
              </div>
            </div>

            {/* Horizontal sub-tabs for All Fields, DND, Actions (Segmented Control style) */}
            <Tabs
              label="Contact sections"
              size="sm"
              className="w-full justify-between"
              items={[
                { key: 'fields' as const, label: 'All fields' },
                { key: 'dnd' as const, label: 'DND' },
                { key: 'actions' as const, label: 'Actions' },
              ]}
              value={activeSubTab}
              onChange={setActiveSubTab}
            />

            {/* Sub-tab content */}
            <div className="space-y-4 min-h-[120px]">
              {activeSubTab === 'fields' && (
                <div className="space-y-3 animate-in fade-in duration-200">
                  {/* Search box */}
                  <TextField
                    fieldSize="md"
                    type="text"
                    placeholder="Search fields and folders"
                    aria-label="Search fields and folders"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    prefix={<Search className="ml-3 h-3.5 w-3.5 shrink-0 text-zinc-400" />}
                  />

                  {/* Accordion list */}
                  <div className="space-y-2">
                    {/* Contact Section */}
                    <div className="border border-zinc-100 dark:border-white/5 rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedSection(expandedSection === 'contact' ? null : 'contact')}
                        className="w-full flex items-center justify-between py-2 px-3 bg-zinc-50 dark:bg-zinc-800/50 text-[12px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200"
                      >
                        <span>Contact</span>
                        <span className="text-[12px] text-zinc-400">{expandedSection === 'contact' ? '▲' : '▼'}</span>
                      </button>
                      {expandedSection === 'contact' && (
                        <div className="p-3 bg-white/5 dark:bg-neutral-900/10 space-y-1">
                          <EditableRowField
                            label="First name"
                            value={lead.firstName || (lead.name ? lead.name.split(' ')[0] : '')}
                            onSave={(v) => updateLeadField({ firstName: v })}
                          />
                          <EditableRowField
                            label="Last name"
                            value={lead.lastName || (lead.name && lead.name.split(' ').length > 1 ? lead.name.split(' ').slice(1).join(' ') : '')}
                            onSave={(v) => updateLeadField({ lastName: v })}
                          />
                          <EditableRowField
                            label="Email"
                            value={isPlaceholderEmail(lead.email) ? '' : lead.email}
                            onSave={(v) => updateLeadField({ email: v })}
                          />
                          <EditableRowField
                            label="Phone"
                            value={lead.phone}
                            onSave={(v) => updateLeadField({ phone: v })}
                          />
                          <RowField label="Contact source" value={lead.source} />
                          <RowField label="Referred by" value={lead.referrer} placeholder="--" />
                        </div>
                      )}
                    </div>

                    {/* Social Fitness Offer Details */}
                    <div className="border border-zinc-100 dark:border-white/5 rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedSection(expandedSection === 'social' ? null : 'social')}
                        className="w-full flex items-center justify-between py-2 px-3 bg-zinc-50 dark:bg-zinc-800/50 text-[12px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200"
                      >
                        <span>Offer details</span>
                        <span className="text-[12px] text-zinc-400">{expandedSection === 'social' ? '▲' : '▼'}</span>
                      </button>
                      {expandedSection === 'social' && (
                        <div className="p-3 bg-white/5 dark:bg-neutral-900/10 space-y-1">
                          <EditableRowField
                            label="Offer Claimed"
                            value={lead.offer}
                            placeholder="No active offers found."
                            onSave={(v) => updateLeadField({ offer: v })}
                          />
                          <RowField label="Goals" value={lead.goals} />
                          <EditableRowField
                            label="Notes"
                            value={lead.notes}
                            multiline
                            onSave={(v) => updateLeadField({ notes: v })}
                          />
                          <EditableRowField
                            label="Further Notes"
                            value={lead.furtherNotes}
                            multiline
                            onSave={(v) => updateLeadField({ furtherNotes: v })}
                          />
                        </div>
                      )}
                    </div>

                    {/* Hapana Fields */}
                    <div className="border border-zinc-100 dark:border-white/5 rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedSection(expandedSection === 'hapana' ? null : 'hapana')}
                        className="w-full flex items-center justify-between py-2 px-3 bg-zinc-50 dark:bg-zinc-800/50 text-[12px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200"
                      >
                        <span>Hapana Fields</span>
                        <span className="text-[12px] text-zinc-400">{expandedSection === 'hapana' ? '▲' : '▼'}</span>
                      </button>
                      {expandedSection === 'hapana' && (
                        <div className="p-3 bg-white/5 dark:bg-neutral-900/10 space-y-1">
                          <EditableRowField
                            label="Plan"
                            value={lead.fitnessPlan}
                            placeholder="--"
                            onSave={(v) => updateLeadField({ fitnessPlan: v })}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeSubTab === 'dnd' && (
                <div className="space-y-2 animate-in fade-in duration-200">
                <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/20 p-3 dark:border-white/5 dark:bg-white/5">
                  <Switch
                    checked={aiEnabled}
                    onChange={toggleAI}
                    disabled={aiSaving}
                    label={aiEnabled ? 'Turn off AI auto-reply' : 'Turn on AI auto-reply'}
                  />
                  <div className="min-w-0">
                    <div className="text-[13px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                      AI Auto-Reply
                    </div>
                    <p className="text-[12px] font-semibold leading-snug text-zinc-400">
                      {aiEnabled
                        ? 'AI is actively replying to this contact.'
                        : 'AI is OFF — you reply manually.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/20 p-3 dark:border-white/5 dark:bg-white/5">
                  <Switch
                    checked={!!lead.dndEnabled}
                    onChange={toggleDND}
                    disabled={dndSaving}
                    label={lead.dndEnabled ? 'Turn off Do Not Disturb' : 'Turn on Do Not Disturb'}
                  />
                  <div className="min-w-0">
                    <div className="text-[13px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                      Do Not Disturb
                    </div>
                    <p className="text-[12px] font-semibold leading-snug text-zinc-400">
                      {lead.dndEnabled
                        ? 'Automated messages are silenced.'
                        : 'Stops automated follow-ups and AI replies.'}
                    </p>
                  </div>
                </div>
                </div>
              )}

              {activeSubTab === 'actions' && (
                <div className="space-y-2 animate-in fade-in duration-200">
                  <Button variant="secondary" className="w-full justify-start" leftIcon={<Check className="h-4 w-4" />}>
                    Mark Closed
                  </Button>
                  <Button variant="secondary" className="w-full justify-start" leftIcon={<User className="h-4 w-4" />}>
                    Reassign Owner
                  </Button>
                </div>
              )}
            </div>

            {error && (
              <p className="text-[12px] font-bold text-rose-500 dark:text-rose-400">{error}</p>
            )}
          </div>
        ) : (
          <p className="py-10 text-center text-[13px] font-semibold text-zinc-400">
            Select a contact to view details.
          </p>
        )}
      </div>
    </aside>
  );
}

function RowField({ label, value, placeholder }: { label: string; value?: string; placeholder?: string }) {
  return (
    <div className="py-1.5 border-b border-zinc-100 dark:border-white/5 last:border-none">
      <span className="text-[12px] font-extrabold uppercase tracking-wider text-zinc-400 block">
        {label}
      </span>
      <span className="text-[13px] font-bold text-zinc-800 dark:text-zinc-200 block mt-0.5">
        {value || placeholder || '--'}
      </span>
    </div>
  );
}

// Click-to-edit row — shows the saved value until clicked, then swaps to an
// input/textarea; Enter or blur saves via onSave, Escape discards the draft.
function EditableRowField({
  label,
  value,
  placeholder,
  onSave,
  multiline,
}: {
  label: string;
  value?: string;
  placeholder?: string;
  onSave: (value: string) => void | Promise<void>;
  multiline?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(value || '');
  }, [value, editing]);

  async function commit() {
    setEditing(false);
    if (draft === (value || '')) return;
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="py-1.5 border-b border-zinc-100 dark:border-white/5 last:border-none">
      <span className="text-[12px] font-extrabold uppercase tracking-wider text-zinc-400 block">
        {label}
      </span>
      {editing ? (
        multiline ? (
          <Textarea
            autoFocus
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setDraft(value || '');
                setEditing(false);
              }
            }}
            className="mt-0.5"
          />
        ) : (
          <Input
            type="text"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                setDraft(value || '');
                setEditing(false);
              }
            }}
            className="mt-0.5"
          />
        )
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          disabled={saving}
          className="w-full -mx-0.5 block rounded px-0.5 py-0 text-left text-[13px] font-bold text-zinc-800 transition-colors hover:bg-white/10 dark:text-zinc-200"
        >
          {saving ? (
            <Loader2 className="mt-0.5 h-3 w-3 animate-spin text-zinc-400" />
          ) : (
            <span className="mt-0.5 block whitespace-pre-wrap">{value || placeholder || '--'}</span>
          )}
        </button>
      )}
    </div>
  );
}

function isPlaceholderEmail(email?: string): boolean {
  if (!email) return true;
  // Auto-generated leads (WhatsApp/SMS/Messenger/Instagram inbound) get a
  // fabricated "<channel>-<contact>@example.com" address — see
  // emailPlaceholder in apps/api/internal/messaging/service.go.
  return email.endsWith('@example.com') || email.endsWith('@placeholder.com') || email.includes('placeholder');
}
