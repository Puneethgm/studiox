'use client';

// Scheduled (15b): the messages waiting to go out, and the sheet that schedules or edits one.

import { FileText, Image as ImageIcon, Music, Pencil, Plus, RotateCw, Send, Trash2, Video } from 'lucide-react';
import { useState } from 'react';
import { Pill } from '@/app/admin/leads/parts';
import { KindLogo } from '@/app/admin/studios/[studioId]/channels/KindLogo';
import { zoneOrUndefined } from '@/app/admin/social-planner/zone';
import { Button } from '@/components/ui/Button';
import { Menu } from '@/components/ui/Menu';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import type { Attachment, ChannelKind, Studio } from '@/lib/types';
import { InboxTable } from './InboxTable';
import { attachmentKind, attachmentName, channelLabel, contactName, displayContact } from './logic';
import type { PendingJob } from './model';
import { ScheduleSheet } from './ScheduleSheet';
import { jobState, jobSummary, jobTime, matches } from './toolLogic';
import { Initials } from './toolParts';
import type { ToolsState } from './useTools';

const RETRY_HELP = 'Retries every blocked message now. A message still over today’s WhatsApp daily limit will go blocked again until the limit resets or is raised.';
// 1024–1279: the channel is its logo alone and the date takes two lines, so names and messages keep their room.
const GRID = 'lg:grid-cols-[minmax(0,1.3fr)_56px_minmax(0,1.2fr)_100px_92px_64px_32px] xl:grid-cols-[minmax(0,1.1fr)_128px_minmax(0,1.7fr)_144px_140px_64px_32px]';
const TONE = { butter: 'bg-site-butter text-site-ink2', blush: 'bg-site-blush text-site-ink2' };
const MEDIA_ICON = { image: ImageIcon, video: Video, audio: Music, document: FileText };

export function ScheduledTab({ tools, studio, channels }: { tools: ToolsState; studio?: Studio; channels: ChannelKind[] | null }) {
  const { studioId, jobs, jobsState } = tools;
  const [query, setQuery] = useState('');
  /** null = closed; { job: null } = a new message. */
  const [sheet, setSheet] = useState<{ job: PendingJob | null } | null>(null);
  const tz = zoneOrUndefined(studio?.availabilityTimezone);
  const blocked = jobs.filter((j) => j.status === 'dead').length;
  const rows = jobs.filter((j) => matches(query, contactName(j), displayContact(j.contactValue), j.body, channelLabel(j.channelKind)));
  const add = <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSheet({ job: null })}>Schedule message</Button>;

  const menu = (j: PendingJob) => (
    <Menu label={`Actions for the message to ${contactName(j)}`} items={[
      { key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => setSheet({ job: j }) },
      j.status === 'dead'
        ? { key: 'send', label: 'Retry', icon: <RotateCw />, onSelect: () => void tools.sendJobNow(j) }
        : { key: 'send', label: 'Send now', icon: <Send />, onSelect: () => void tools.sendJobNow(j) },
      { key: 'sep', separator: true },
      { key: 'cancel', label: 'Cancel message', icon: <Trash2 />, tone: 'danger', onSelect: () => void tools.cancelJob(j) },
    ]} />
  );

  return (
    <>
      <InboxTable<PendingJob>
        label="Scheduled messages"
        summary={jobsState === 'ready' && jobs.length > 0 ? jobSummary(jobs) : ''}
        search={{ value: query, onChange: setQuery, placeholder: 'Search recipients or messages' }}
        actions={<>
          {blocked > 0 && (
            <Tooltip label={<span className="block break-normal">{RETRY_HELP}</span>}>
              <span className="inline-flex">
                <Button size="sm" variant="outline" className="bg-white" disabled={tools.retrying} onClick={() => void tools.retryBlocked()}
                  leftIcon={<RotateCw className={cn('h-3.5 w-3.5', tools.retrying && 'animate-spin motion-reduce:animate-none')} />}>
                  {tools.retrying ? 'Retrying…' : `Retry blocked (${blocked})`}
                </Button>
              </span>
            </Tooltip>
          )}
          {add}
        </>}
        columns={[
          { key: 'who', header: 'Recipient', cell: (j) => <Who job={j} /> },
          { key: 'channel', header: 'Channel', cell: (j) => <Channel kind={j.channelKind} /> },
          { key: 'message', header: 'Message', cell: (j) => <Message job={j} /> },
          { key: 'when', header: 'Scheduled for', cell: (j) => <span className="block tabular-nums xl:truncate" suppressHydrationWarning>{jobTime(j.scheduledFor, tz)}</span> },
          { key: 'status', header: 'Status', cell: (j) => <Status job={j} /> },
          { key: 'attempts', header: 'Attempts', align: 'right', cell: (j) => <span className="tabular-nums">{j.attempts}</span> },
        ]}
        grid={GRID}
        rows={rows}
        total={jobs.length}
        rowKey={(j) => j.id}
        menu={menu}
        stacked={(j) => (
          <div className="space-y-1.5">
            <Who job={j} />
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-site-ink/70">
              <Channel kind={j.channelKind} />
              <span aria-hidden="true">·</span>
              <span suppressHydrationWarning>{jobTime(j.scheduledFor, tz)}</span>
            </p>
            <Message job={j} />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Status job={j} inline />
              <span className="text-[13px] tabular-nums text-site-ink/55">{j.attempts} {j.attempts === 1 ? 'attempt' : 'attempts'}</span>
            </div>
          </div>
        )}
        state={jobsState}
        onRetry={tools.reloadJobs}
        errorTitle="Couldn’t load the scheduled messages"
        empty={{ text: 'No scheduled messages. Schedule one to send it later.', action: add }}
      />
      {sheet && (
        <ScheduleSheet key={sheet.job?.id ?? 'new'} studioId={studioId} studio={studio} channels={channels} job={sheet.job}
          templates={tools.templates} links={tools.triggerLinks} onClose={() => setSheet(null)} onSchedule={tools.scheduleJobs} onUpdate={tools.updateJob} />
      )}
    </>
  );
}

function Who({ job }: { job: PendingJob }) {
  const name = contactName(job), value = displayContact(job.contactValue);
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Initials name={name} />
      <div className="min-w-0">
        <p className="truncate font-medium" title={name}>{name}</p>
        {value !== name && <p className="truncate text-[13px] leading-4 text-site-ink/55" title={value}>{value}</p>}
      </div>
    </div>
  );
}

function Channel({ kind }: { kind: ChannelKind }) {
  return <span className="flex min-w-0 max-w-full items-center gap-2" title={channelLabel(kind)}><span aria-hidden="true" className="flex shrink-0"><KindLogo kind={kind} /></span><span className="truncate lg:max-xl:sr-only">{channelLabel(kind)}</span></span>;
}

/** One line, whatever the length; the tooltip has the whole message and the file's name. */
function Message({ job }: { job: PendingJob }) {
  const file: Attachment | undefined = job.attachments?.[0];
  const Icon = file ? MEDIA_ICON[attachmentKind(file)] : null;
  const tip = (
    <span className="block whitespace-pre-line break-normal [overflow-wrap:anywhere]">
      {job.body}
      {file && <span className="mt-1 block text-white/70">File: {attachmentName(file)}</span>}
    </span>
  );
  return (
    <Tooltip label={tip}>
      <span className="flex min-w-0 items-center gap-1.5">
        {Icon && <Icon className="h-4 w-4 shrink-0 text-site-ink/60" strokeWidth={1.75} role="img" aria-label={`Has a file: ${attachmentName(file!)}`} />}
        <span className="min-w-0 truncate">{job.body || (file ? attachmentName(file) : '')}</span>
      </span>
    </Tooltip>
  );
}

function Status({ job, inline }: { job: PendingJob; inline?: boolean }) {
  const s = jobState(job);
  return (
    <div className={cn('flex min-w-0', inline ? 'flex-wrap items-center gap-x-2' : 'flex-col items-start gap-0.5')}>
      <Pill className={TONE[s.tone]}>{s.label}</Pill>
      {s.reason && <Tooltip label={<span className="block break-normal">{s.reason}</span>}><span className="block max-w-full truncate text-[13px] leading-4 text-site-ink/60">{s.reason}</span></Tooltip>}
    </div>
  );
}
