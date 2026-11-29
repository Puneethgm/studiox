'use client';

// Tracked links (15e): short addresses that count their clicks, and the sheet that makes one. The address shown and copied is
// always a public one (the API's own, or built from NEXT_PUBLIC_API_URL), never localhost.

import { Copy, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Menu } from '@/components/ui/Menu';
import { Sheet } from '@/components/ui/Sheet';
import { Tooltip } from '@/components/ui/Tooltip';
import { linkToast, toast } from '@/components/ui/toast';
import { InboxTable } from './InboxTable';
import { trackedLinkUrl } from './logic';
import type { TriggerLink } from './model';
import { destinationText, errorText, matches, shortTracked, webUrlError } from './toolLogic';
import { ERROR, LABEL, useDiscardGuard } from './toolParts';
import type { ToolsState } from './useTools';

const PUBLIC_API = process.env.NEXT_PUBLIC_API_URL;
const GRID = 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_196px_52px_32px] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_300px_88px_32px]';
const FORM_ID = 'tracked-link-form';

async function copy(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    linkToast('Couldn’t copy. Copy the selected link yourself.', url);
  }
}

export function TrackedLinksTab({ tools }: { tools: ToolsState }) {
  const { triggerLinks, linksState } = tools;
  const [query, setQuery] = useState('');
  /** null = closed; { link: null } = a new one. */
  const [sheet, setSheet] = useState<{ link: TriggerLink | null } | null>(null);
  const rows = triggerLinks.filter((l) => matches(query, l.name, l.url));
  const add = <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSheet({ link: null })}>New tracked link</Button>;

  return (
    <>
      <InboxTable<TriggerLink>
        label="Tracked links"
        summary="Short links that count how many customers click them."
        search={{ value: query, onChange: setQuery, placeholder: 'Search links' }}
        actions={add}
        columns={[
          { key: 'name', header: 'Name', cell: (l) => <span className="block truncate font-medium" title={l.name}>{l.name}</span> },
          { key: 'to', header: 'Destination', cell: (l) => <Destination url={l.url} /> },
          { key: 'tracked', header: 'Tracked link', cell: (l) => <Tracked link={l} /> },
          { key: 'clicks', header: 'Clicks', align: 'right', cell: (l) => <span className="tabular-nums">{l.clicks.toLocaleString('en-US')}</span> },
        ]}
        grid={GRID}
        rows={rows}
        total={triggerLinks.length}
        rowKey={(l) => l.id}
        menu={(l) => (
          <Menu label={`Actions for ${l.name}`} items={[
            { key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => setSheet({ link: l }) },
            { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', onSelect: () => void tools.deleteLink(l) },
          ]} />
        )}
        stacked={(l) => (
          <div className="space-y-1.5">
            <p className="truncate font-medium">{l.name}</p>
            <Destination url={l.url} />
            <Tracked link={l} />
            <p className="text-[13px] tabular-nums text-site-ink/60">{l.clicks.toLocaleString('en-US')} {l.clicks === 1 ? 'click' : 'clicks'}</p>
          </div>
        )}
        state={linksState}
        onRetry={tools.reloadTriggerLinks}
        errorTitle="Couldn’t load the tracked links"
        empty={{ text: 'No tracked links yet. They show how many customers click your links.', action: add }}
      />
      {sheet && <LinkSheet key={sheet.link?.id ?? 'new'} link={sheet.link} onClose={() => setSheet(null)} onSave={tools.saveLink} />}
    </>
  );
}

function Destination({ url }: { url: string }) {
  // Only a web address becomes a link: the field is typed by people, and a "javascript:" address must not run.
  const safe = /^https?:\/\//i.test(url);
  const text = <span className="min-w-0 truncate">{destinationText(url)}</span>;
  return safe ? (
    <a href={url} target="_blank" rel="noopener noreferrer" title={url} className="flex w-fit max-w-full items-center gap-1.5 rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30">
      {text}
      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-site-ink/60" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : <span className="flex w-fit max-w-full" title={url}>{text}</span>;
}

function Tracked({ link }: { link: TriggerLink }) {
  const url = trackedLinkUrl(link, undefined, PUBLIC_API);
  if (!url) {
    return (
      <Tooltip label={<span className="block break-normal">No public address for tracked links is set up yet, so there is nothing safe to send.</span>}>
        <span className="text-[13px] text-site-ink/55">Not available</span>
      </Tooltip>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Tooltip label={url}>
        <span className="block h-7 min-w-0 flex-1 truncate rounded-[8px] bg-[#EFEDEA] px-2.5 font-mono text-[13px] leading-7 text-site-ink/80 max-lg:flex-none max-lg:max-w-[220px]">{shortTracked(url)}</span>
      </Tooltip>
      <Button size="sm" variant="secondary" className="h-7 shrink-0 rounded-[9px] px-2.5 text-[13px]" aria-label={`Copy the tracked link for ${link.name}`} leftIcon={<Copy className="h-3.5 w-3.5" />} onClick={() => void copy(url)}>Copy</Button>
    </div>
  );
}

function LinkSheet({ link, onClose, onSave }: { link: TriggerLink | null; onClose: () => void; onSave: (id: string | null, content: { name: string; url: string }) => Promise<void> }) {
  const uid = useId();
  const [start] = useState(() => ({ name: link?.name ?? '', url: link?.url ?? '' }));
  const [name, setName] = useState(start.name);
  const [url, setUrl] = useState(start.url);
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const close = useDiscardGuard('link', name !== start.name || url !== start.url, saving, onClose);
  const nameError = tried && !name.trim() ? 'Give the link a name.' : '';
  const urlError = (tried || (left && url.trim())) ? webUrlError(url) ?? '' : '';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!name.trim() || webUrlError(url)) return;
    setSaving(true);
    setFormError('');
    try {
      await onSave(link?.id ?? null, { name: name.trim(), url: url.trim() });
      onClose();
    } catch (err) {
      setFormError(errorText(err, 'Couldn’t save the link. Try again.'));
      setSaving(false);
    }
  }

  return (
    <Sheet
      open onClose={close} fullBelow="sm" title={link ? 'Edit tracked link' : 'New tracked link'}
      footer={<>
        <Button variant="secondary" disabled={saving} onClick={() => void close()}>Cancel</Button>
        <Button type="submit" form={FORM_ID} disabled={saving}>{saving ? 'Saving…' : 'Save link'}</Button>
      </>}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="space-y-5">
        <div>
          <label htmlFor={`${uid}-name`} className={LABEL}>Name</label>
          <Input id={`${uid}-name`} className="text-[14px]" aria-required="true" autoComplete="off" placeholder="e.g. Booking page" value={name} invalid={!!nameError} aria-describedby={nameError ? `${uid}-name-error` : undefined} onChange={(e) => setName(e.target.value)} />
          {nameError && <p id={`${uid}-name-error`} role="alert" className={ERROR}>{nameError}</p>}
        </div>
        <div>
          <label htmlFor={`${uid}-url`} className={LABEL}>Destination URL</label>
          <Input id={`${uid}-url`} type="url" inputMode="url" className="text-[14px]" aria-required="true" autoComplete="off" placeholder="https://yourbusiness.com/book" value={url} invalid={!!urlError} aria-describedby={urlError ? `${uid}-url-error` : undefined} onChange={(e) => setUrl(e.target.value)} onBlur={() => setLeft(true)} />
          {urlError && <p id={`${uid}-url-error`} role="alert" className={ERROR}>{urlError}</p>}
        </div>
        {formError && <p role="alert" className={ERROR}>{formError}</p>}
      </form>
    </Sheet>
  );
}
