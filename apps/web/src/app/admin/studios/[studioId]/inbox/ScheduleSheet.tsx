'use client';

// "Schedule message" (15c) and its edit mode. The channel is chosen here, and the people are read for that channel, so the
// Conversations filters have no say in who can be picked. Times are on the business's own clock.

import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { KindLogo } from '@/app/admin/studios/[studioId]/channels/KindLogo';
import { DateTimeField } from '@/app/admin/social-planner/DateTimeField';
import { nextWholeHour, wallParts, zoneOrUndefined } from '@/app/admin/social-planner/zone';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { Tabs } from '@/components/ui/Tabs';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Attachment, ChannelKind, Lead, Studio } from '@/lib/types';
import { attachmentName, channelLabel, channelOptionLabel, contactName, displayContact, quickRepliesFor, trackedLinkUrl } from './logic';
import type { InboxConversation, LoadState, PendingJob, Template, TriggerLink } from './model';
import { PickList } from './PickList';
import { errorText, people, reachableByPhone, recipientOptions, sendTime, type Recipient } from './toolLogic';
import { ERROR, Initials, LABEL, MediaBox, useDiscardGuard } from './toolParts';
import type { JobContent } from './useScheduled';

const PUBLIC_API = process.env.NEXT_PUBLIC_API_URL;
/** The most chats, and the most leads, the picker reads. The API has no recipient search (BACKEND-NEEDS.md). */
const PICK_LIMIT = 200;
const TEXT_LINK = 'rounded text-[13px] font-medium text-site-ink2 underline decoration-site-ink/30 underline-offset-2 outline-none hover:decoration-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30';

export function ScheduleSheet({ studioId, studio, channels, job, templates, links, onClose, onSchedule, onUpdate }: {
  studioId: string;
  studio?: Studio;
  /** The channels that can send; null while they are being read. */
  channels: ChannelKind[] | null;
  /** The message being edited, or null for a new one. */
  job: PendingJob | null;
  templates: Template[];
  links: TriggerLink[];
  onClose: () => void;
  onSchedule: (channel: ChannelKind, recipients: Recipient[], content: JobContent) => Promise<{ recipient: Recipient; reason: string }[]>;
  onUpdate: (id: number, content: JobContent) => Promise<void>;
}) {
  const uid = useId();
  const tz = zoneOrUndefined(studio?.availabilityTimezone);
  const [start] = useState(() => {
    const at = job ? new Date(job.scheduledFor) : null;
    const ahead = !!at && at.getTime() > Date.now();
    return {
      body: job?.body ?? '', media: job?.attachments?.[0] ?? null as Attachment | null,
      when: (job && !ahead ? 'now' : 'later') as 'now' | 'later',
      ...(ahead ? wallParts(at!, tz) : nextWholeHour(new Date(), tz)),
    };
  });
  const [channel, setChannel] = useState<ChannelKind | ''>(job?.channelKind ?? '');
  const [recipients, setRecipients] = useState<Recipient[]>(() => (job ? [lockedRecipient(job)] : []));
  const [note, setNote] = useState('');
  const [body, setBody] = useState(start.body);
  const [media, setMedia] = useState<Attachment | null>(start.media);
  const [when, setWhen] = useState(start.when);
  const [at, setAt] = useState({ date: start.date, time: start.time });
  const [whenError, setWhenError] = useState('');
  const [formError, setFormError] = useState('');
  const [failed, setFailed] = useState<{ list: { recipient: Recipient; reason: string }[]; sent: number }>({ list: [], sent: 0 });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  // The first connected channel is chosen for you; it stays in view, above the people it offers.
  useEffect(() => { if (!job && !channel && channels?.[0]) setChannel(channels[0]); }, [channels, channel, job]);

  const dirty = job
    ? JSON.stringify([body, media, when, when === 'later' ? at : null]) !== JSON.stringify([start.body, start.media, start.when, start.when === 'later' ? { date: start.date, time: start.time } : null])
    : recipients.length > 0 || !!body.trim() || !!media;
  const close = useDiscardGuard('message', dirty, saving, onClose);

  function changeChannel(next: ChannelKind) {
    // A chat belongs to one channel. A lead picked by phone number can go along to another phone channel.
    const kept = recipients.filter((r) => !r.conversationId && reachableByPhone(next));
    const dropped = recipients.length - kept.length;
    setChannel(next);
    setRecipients(kept);
    setFailed({ list: [], sent: 0 });
    setNote(dropped ? `${dropped === 1 ? '1 person isn’t' : `${dropped} people aren’t`} on ${channelOptionLabel(next, channels ?? [next])}, so ${dropped === 1 ? 'they were' : 'they were all'} removed.` : '');
  }

  const toggle = (r: Recipient) => { setNote(''); setRecipients((all) => (all.some((x) => x.key === r.key) ? all.filter((x) => x.key !== r.key) : [...all, r])); };

  const replies = channel ? quickRepliesFor(templates, channel) : [];
  // One text goes to everyone, so the link can't carry one lead's id.
  const tracked = links.flatMap((l) => { const url = trackedLinkUrl(l, undefined, PUBLIC_API); return url ? [{ id: l.id, label: l.name, sub: l.url, url }] : []; });
  const canTrack = tracked.length > 0 || (!!PUBLIC_API && links.length === 0);

  const ready = !!channel && recipients.length > 0 && (!!body.trim() || !!media) && !saving && !uploading;

  async function submit() {
    if (!ready || !channel) return;
    const time = sendTime(when, at.date, at.time, tz);
    if (time.error !== undefined) { setWhenError(time.error); return; }
    const content: JobContent = { body: body.trim(), scheduledFor: time.iso, attachments: media ? [{ type: media.type, url: media.url, name: media.name ?? attachmentName(media) }] : [] };
    setSaving(true);
    setFormError('');
    setFailed({ list: [], sent: 0 });
    try {
      if (job) {
        await onUpdate(job.id, content);
        toast('Message updated');
        onClose();
        return;
      }
      const missed = await onSchedule(channel, recipients, content);
      const sent = recipients.length - missed.length;
      if (sent) toast(`Scheduled for ${people(sent)}`);
      if (!missed.length) { onClose(); return; }
      // Only the people it failed for stay picked, so trying again can't send anyone a second copy.
      setRecipients(missed.map((m) => m.recipient));
      setFailed({ list: missed, sent });
    } catch (e) {
      setFormError(errorText(e, job ? 'Couldn’t update the message. Try again.' : 'Couldn’t schedule the message. Try again.'));
    }
    setSaving(false);
  }

  const options = channels && job && !channels.includes(job.channelKind) ? [job.channelKind, ...channels] : channels ?? (job ? [job.channelKind] : []);
  const label = saving ? (job ? 'Updating…' : 'Scheduling…') : job ? 'Update message' : recipients.length ? `Schedule for ${people(recipients.length)}` : 'Schedule message';

  return (
    <Sheet
      open onClose={close} fullBelow="sm" title={job ? 'Edit scheduled message' : 'Schedule message'}
      footer={<>
        <Button variant="secondary" disabled={saving} onClick={() => void close()}>Cancel</Button>
        <Button disabled={!ready} onClick={() => void submit()}>{label}</Button>
      </>}
    >
      <div className="space-y-5">
        <div>
          <label htmlFor={`${uid}-channel`} className={LABEL}>Channel</label>
          <span className="relative block">
            {channel && <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 flex -translate-y-1/2"><KindLogo kind={channel} /></span>}
            <Select id={`${uid}-channel`} required className={cn('text-[14px]', channel && 'pl-9')} value={channel} disabled={!!job || options.length === 0}
              onChange={(e) => changeChannel(e.target.value as ChannelKind)}>
              {!channel && <option value="">{channels === null ? 'Loading channels…' : 'No connected channels'}</option>}
              {options.map((k) => <option key={k} value={k}>{channelOptionLabel(k, options)}</option>)}
            </Select>
          </span>
          {channels?.length === 0 && !job && (
            <p className="mt-1.5 text-[13px] text-site-ink/60">
              Messages need a connected channel. <Link href={`/admin/studios/${studioId}/channels`} className="font-medium text-site-ink2 underline underline-offset-2">Connect one in Channels</Link>
            </p>
          )}
        </div>

        <div role="group" aria-labelledby={`${uid}-who`}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <p id={`${uid}-who`} className="text-[14px] font-medium text-site-ink2">Recipients</p>
            <p className="text-[13px] tabular-nums text-site-ink/60" aria-live="polite">{recipients.length} selected</p>
          </div>
          <div className="rounded-[12px] border border-[var(--border-default)] p-2">
            {recipients.length > 0 && (
              <ul className={cn('flex max-h-32 flex-wrap gap-1.5 overflow-y-auto', !job && 'mb-2')}>
                {recipients.map((r) => (
                  <li key={r.key} className={cn('inline-flex h-7 max-w-full items-center gap-1.5 rounded-[9px] bg-[#EFEDEA] pl-1', job ? 'pr-2.5' : 'pr-0.5')}>
                    <Initials name={r.name} small />
                    <span className="max-w-[180px] truncate text-[13px] font-medium text-site-ink2">{r.name}</span>
                    {!job && (
                      <button type="button" aria-label={`Remove ${r.name}`} onClick={() => toggle(r)} className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px] text-site-ink/60 outline-none hover:bg-site-ink/[.07] hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30">
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!job && <RecipientPicker key={channel} studioId={studioId} channel={channel} chosen={recipients} onToggle={toggle} />}
          </div>
          {job && <p className="mt-1.5 text-[13px] text-site-ink/60">The recipient can’t be changed. To send it to someone else, schedule a new message.</p>}
          {note && <p role="status" className="mt-1.5 text-[13px] text-site-ink/70">{note}</p>}
        </div>

        <div>
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <label htmlFor={`${uid}-body`} className="text-[14px] font-medium text-site-ink2">Message</label>
            <span className="flex gap-3">
              <PickList label="Quick replies" search="Search quick replies" side="bottom" align="end" after={box}
                empty={channel ? `No quick replies for ${channelLabel(channel)}. Add one in Quick replies.` : 'Choose a channel first.'}
                items={replies.map((t) => ({ id: t.id, label: t.name, sub: t.body }))}
                onPick={(id) => {
                  const t = replies.find((x) => x.id === id);
                  if (!t) return;
                  setBody((b) => (b ? `${b}\n${t.body}` : t.body));
                  const file = t.attachments?.[0];
                  if (file?.url) setMedia({ type: file.type || 'image', url: file.url, name: file.name || attachmentName(file) });
                }}
                trigger={<button type="button" className={TEXT_LINK}>Insert quick reply</button>} />
              {canTrack && (
                <PickList label="Tracked links" search="Search tracked links" side="bottom" align="end" after={box} empty="No tracked links yet." items={tracked}
                  onPick={(id) => { const l = tracked.find((x) => x.id === id); if (l) setBody((b) => (b ? `${b.replace(/\s+$/, '')} ${l.url}` : l.url)); }}
                  trigger={<button type="button" className={TEXT_LINK}>Insert tracked link</button>} />
              )}
            </span>
          </div>
          <Textarea ref={box} id={`${uid}-body`} rows={5} className="text-[14px] leading-5" aria-required={!media} aria-describedby={`${uid}-count`} value={body} placeholder="Write the message" onChange={(e) => setBody(e.target.value)} />
          <p id={`${uid}-count`} className="mt-1.5 text-[13px] tabular-nums text-site-ink/55">{body.length.toLocaleString('en-US')} {body.length === 1 ? 'character' : 'characters'}</p>
        </div>

        <MediaBox studioId={studioId} value={media} onChange={setMedia} onBusy={setUploading} />

        <div>
          <p id={`${uid}-when`} className={LABEL}>When</p>
          <Tabs<'now' | 'later'> variant="ink" size="sm" label="When to send" value={when} onChange={(v) => { setWhen(v); setWhenError(''); }}
            items={[{ key: 'now', label: 'Send now' }, { key: 'later', label: 'Pick a time' }]} />
          {when === 'later' && (
            <div className="mt-2.5">
              <DateTimeField labelId={`${uid}-whenf`} compact hideLegend date={at.date} time={at.time} error={whenError} timeZone={tz}
                hint={tz ? `In ${studio?.name ?? 'your business'}’s time zone` : 'In your time zone'}
                onChange={(v) => { setAt(v); setWhenError(''); }} />
            </div>
          )}
        </div>

        {failed.list.length > 0 && (
          <div role="alert" className="rounded-[12px] border border-red-200 bg-red-50 px-3 py-2.5 text-[14px] leading-5 text-red-700">
            <p className="font-medium">Couldn’t schedule for {people(failed.list.length)}.{failed.sent > 0 && ` The other ${failed.sent === 1 ? 'one is' : `${failed.sent} are`} scheduled.`}</p>
            <ul className="mt-1">{failed.list.map((f) => <li key={f.recipient.key} className="break-words">{f.recipient.name}: {f.reason}</li>)}</ul>
          </div>
        )}
        {formError && <p role="alert" className={ERROR}>{formError}</p>}
      </div>
    </Sheet>
  );
}

function lockedRecipient(job: PendingJob): Recipient {
  const name = contactName(job), sub = displayContact(job.contactValue);
  return { key: `conv:${job.conversationId}`, conversationId: job.conversationId, name, sub: sub === name ? '' : sub };
}

/** A search field that opens the list of people on this channel; picking keeps it open, so several can be ticked. */
function RecipientPicker({ studioId, channel, chosen, onToggle }: { studioId: string; channel: ChannelKind | ''; chosen: Recipient[]; onToggle: (r: Recipient) => void }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<LoadState>('loading');
  const [found, setFound] = useState<{ conversations: InboxConversation[]; leads: Lead[] }>({ conversations: [], leads: [] });

  const load = useCallback(async () => {
    if (!channel) return;
    setState('loading');
    try {
      const base = `/api/v1/studios/${studioId}`;
      const [chats, leads] = await Promise.all([
        api<{ conversations?: InboxConversation[] }>(`${base}/messaging/conversations?channelKind=${channel}&limit=${PICK_LIMIT}`, { cache: 'no-store' }),
        // Someone who may not see Leads still gets the chats.
        reachableByPhone(channel) ? api<{ leads?: Lead[] }>(`${base}/leads?limit=${PICK_LIMIT}`, { cache: 'no-store' }).catch(() => ({ leads: [] as Lead[] })) : Promise.resolve({ leads: [] as Lead[] }),
      ]);
      setFound({ conversations: chats.conversations ?? [], leads: leads.leads ?? [] });
      setState('ready');
    } catch {
      setState('error');
    }
  }, [studioId, channel]);
  useEffect(() => { void load(); }, [load]);

  const options = useMemo(() => (channel ? recipientOptions(channel, found.conversations, found.leads) : []), [channel, found]);
  const picked = new Set(chosen.map((r) => r.key));
  const groups = [
    { heading: 'Conversations', items: options.filter((o) => o.conversationId) },
    { heading: 'Leads', items: options.filter((o) => !o.conversationId) },
  ].filter((g) => g.items.length);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" disabled={!channel} aria-haspopup="listbox" className="flex h-8 w-full items-center gap-2 rounded-[10px] border border-[var(--border-default)] bg-white px-2.5 text-left text-[14px] text-site-ink/50 outline-none hover:border-site-ink/25 focus-visible:ring-2 focus-visible:ring-site-ink/30 disabled:cursor-not-allowed disabled:opacity-60">
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />Add a conversation or lead
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        {/* z-[140]: above the sheet (the shared Dialog is z-[100]). */}
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-[140] w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-[14px] border border-site-ink/[0.07] bg-white shadow-card-hover">
          <Command label="Recipients">
            <div className="flex items-center gap-2 border-b border-site-ink/[0.07] px-3">
              <Search className="h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />
              <Command.Input placeholder="Search by name or number" className="h-10 w-full bg-transparent text-[14px] outline-none placeholder:text-zinc-400" />
            </div>
            <Command.List className="max-h-[260px] overflow-y-auto p-1.5" aria-multiselectable="true">
              {state === 'loading' ? <p role="status" className="px-3 py-6 text-center text-[14px] text-site-ink/55">Loading…</p>
                : state === 'error' ? (
                  <p role="alert" className="px-3 py-6 text-center text-[14px] text-site-ink/70">Couldn’t load the list. <button type="button" className={cn(TEXT_LINK, 'text-[14px]')} onClick={() => void load()}>Try again</button></p>
                ) : (
                  <>
                    <Command.Empty className="px-3 py-6 text-center text-[14px] text-site-ink/55">
                      {options.length ? 'Nobody matches.' : `Nobody on ${channel ? channelLabel(channel) : 'this channel'} yet.`}
                    </Command.Empty>
                    {groups.map((g) => (
                      <Command.Group key={g.heading} heading={g.heading} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-1.5 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:text-site-ink/55">
                        {g.items.map((o) => (
                          <Command.Item key={o.key} value={`${o.name} ${o.sub} ${o.key}`} onSelect={() => onToggle(o)} className="flex cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 aria-selected:bg-site-ink/[0.05]">
                            <Initials name={o.name} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[14px] font-medium leading-[18px] text-site-ink2">{o.name}</span>
                              {o.sub && <span className="block truncate text-[13px] leading-4 text-site-ink/55">{o.sub}</span>}
                            </span>
                            {picked.has(o.key) && <><Check className="h-4 w-4 shrink-0 text-site-ink2" aria-hidden="true" /><span className="sr-only">Selected</span></>}
                          </Command.Item>
                        ))}
                      </Command.Group>
                    ))}
                  </>
                )}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
