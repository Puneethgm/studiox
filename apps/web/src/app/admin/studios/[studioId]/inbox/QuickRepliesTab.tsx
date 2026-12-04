'use client';

// Quick replies (15d): the answers the composer offers, and the sheet that writes one.

import { FileText, Image as ImageIcon, Music, Pencil, Plus, Trash2, Video } from 'lucide-react';
import { useState } from 'react';
import { KindLogo } from '@/app/admin/studios/[studioId]/channels/KindLogo';
import { Button } from '@/components/ui/Button';
import { Menu } from '@/components/ui/Menu';
import { Tooltip } from '@/components/ui/Tooltip';
import type { ChannelKind } from '@/lib/types';
import { InboxTable } from './InboxTable';
import { attachmentKind, attachmentName, channelOptionLabel, sortKinds } from './logic';
import type { Template } from './model';
import { QuickReplySheet } from './QuickReplySheet';
import { logoKinds, matches } from './toolLogic';
import type { ToolsState } from './useTools';

const GRID = 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_132px_32px] xl:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)_184px_32px]';
const MEDIA_ICON = { image: ImageIcon, video: Video, audio: Music, document: FileText };

export function QuickRepliesTab({ tools }: { tools: ToolsState }) {
  const { studioId, templates, templatesState } = tools;
  const [query, setQuery] = useState('');
  /** null = closed; { reply: null } = a new one. */
  const [sheet, setSheet] = useState<{ reply: Template | null } | null>(null);
  const rows = templates.filter((t) => matches(query, t.name, t.body));
  const add = <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSheet({ reply: null })}>New quick reply</Button>;

  return (
    <>
      <InboxTable<Template>
        label="Quick replies"
        summary="Answers you send often. Pick one from the composer in any chat."
        search={{ value: query, onChange: setQuery, placeholder: 'Search quick replies' }}
        actions={add}
        columns={[
          { key: 'name', header: 'Name', cell: (t) => <Name reply={t} /> },
          { key: 'message', header: 'Message', cell: (t) => <Message body={t.body} /> },
          { key: 'channels', header: 'Channels', cell: (t) => <Channels kinds={t.channelKinds} /> },
        ]}
        grid={GRID}
        rows={rows}
        total={templates.length}
        rowKey={(t) => t.id}
        menu={(t) => (
          <Menu label={`Actions for ${t.name}`} items={[
            { key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => setSheet({ reply: t }) },
            { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', onSelect: () => void tools.deleteTemplate(t) },
          ]} />
        )}
        stacked={(t) => (
          <div className="space-y-1.5">
            <Name reply={t} />
            <Message body={t.body} />
            <Channels kinds={t.channelKinds} />
          </div>
        )}
        state={templatesState}
        onRetry={tools.reloadTemplates}
        errorTitle="Couldn’t load the quick replies"
        empty={{ text: 'No quick replies yet. Save answers you send often.', action: add }}
      />
      {sheet && <QuickReplySheet key={sheet.reply?.id ?? 'new'} studioId={studioId} reply={sheet.reply} onClose={() => setSheet(null)} onSave={tools.saveTemplate} />}
    </>
  );
}

function Name({ reply }: { reply: Template }) {
  const file = reply.attachments?.[0];
  const Icon = file ? MEDIA_ICON[attachmentKind(file)] : null;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="truncate font-medium" title={reply.name}>{reply.name}</span>
      {Icon && (
        <Tooltip label={<span className="block break-normal [overflow-wrap:anywhere]">{attachmentName(file!)}</span>}>
          <span className="inline-flex shrink-0"><Icon className="h-4 w-4 text-site-ink/60" strokeWidth={1.75} role="img" aria-label={`Has a file: ${attachmentName(file!)}`} /></span>
        </Tooltip>
      )}
    </div>
  );
}

function Message({ body }: { body: string }) {
  return (
    <Tooltip label={<span className="block whitespace-pre-line break-normal [overflow-wrap:anywhere]">{body}</span>}>
      <span className="block truncate text-site-ink/75">{body}</span>
    </Tooltip>
  );
}

function Channels({ kinds }: { kinds: string[] | null | undefined }) {
  if (!kinds?.length) return <span className="text-site-ink/70">All channels</span>;
  const all = sortKinds(kinds as ChannelKind[]);
  const names = all.map((k) => channelOptionLabel(k, all)).join(', ');
  return (
    <Tooltip label={<span className="block break-normal">{names}</span>}>
      <span role="img" aria-label={names} className="flex w-fit flex-wrap items-center gap-2.5">
        {logoKinds(kinds).map((k) => <span key={k} aria-hidden="true" className="inline-flex"><KindLogo kind={k} /></span>)}
      </span>
    </Tooltip>
  );
}
