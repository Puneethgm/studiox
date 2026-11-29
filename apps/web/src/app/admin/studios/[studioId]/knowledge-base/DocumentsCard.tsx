'use client';

// The Documents card: a table of what the assistant reads (name, topic, how much text, a ⋯ menu), with "Add files" in its header.
// From 1024px it is a table; below, each document is a small stacked item with its topic select under the name.
// The API stores no "added" date for a document, so there is no such column (see the report).

import { Eye, FileImage, FileJson, FileSpreadsheet, FileText, Presentation, Trash2, Upload, type LucideIcon } from 'lucide-react';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Menu } from '@/components/ui/Menu';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { SaveState } from './SaveState';
import { FITNESS_TOPICS, GENERAL, fileKind, isRealUrl, topicValue, wordCount, wordsLabel, type FileKind, type KBFile } from './logic';
import type { SaveStatus } from './useAutosave';

const ICON: Record<FileKind, LucideIcon> = { pdf: FileText, word: FileText, text: FileText, sheet: FileSpreadsheet, slides: Presentation, image: FileImage, json: FileJson };

// Name | Topic | Text | ⋯  (DOM order of the cells in the header and every row)
const COLS = 'lg:grid-cols-[minmax(0,1fr)_200px_124px_36px]';

function TextCell({ text }: { text: string }) {
  const n = wordCount(text);
  return n > 0
    ? <span className="tabular-nums text-site-ink/70">{wordsLabel(n)}</span>
    : <Tooltip label="We couldn’t find any text in this file, so the assistant can’t use it."><span className="text-rose-600">No text found</span></Tooltip>;
}

function TopicSelect({ file, onChange }: { file: KBFile; onChange: (v: string) => void }) {
  return (
    <Select aria-label={`Topic for ${file.name}`} fieldSize="dense" className="text-[14px]" value={topicValue(file.platform)} onChange={(e) => onChange(e.target.value)}>
      <option value={GENERAL}>General</option>
      <optgroup label="Fitness and wellness">
        {FITNESS_TOPICS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </optgroup>
    </Select>
  );
}

export function DocumentsCard({ files, status, onRetry, onAdd, onView, onRemove, onTopic }: {
  files: KBFile[];
  status: SaveStatus;
  onRetry: () => void;
  onAdd: () => void;
  onView: (index: number) => void;
  onRemove: (index: number) => void;
  onTopic: (index: number, value: string) => void;
}) {
  async function remove(i: number) {
    const f = files[i];
    if (!f) return;
    if (!(await confirmDialog({ title: `Remove ${f.name}?`, message: 'The assistant will stop using it.', confirmLabel: 'Remove', tone: 'danger', destructive: true }))) return;
    onRemove(i);
    toast(`Removed ${f.name}`);
  }

  return (
    <Card
      serifTitle noPadding
      title="Documents"
      action={(
        <div className="flex items-center gap-3">
          <SaveState status={status} onRetry={onRetry} />
          <Button size="sm" variant="secondary" leftIcon={<Upload className="h-4 w-4" />} onClick={onAdd}>Add files</Button>
        </div>
      )}
    >
      {files.length === 0 ? (
        <EmptyState
          icon={<SiteIcon icon={FileText} className="h-9 w-9" />}
          title="No documents yet."
          description="Add price lists, menus, policies or FAQs for the assistant to read."
          action={<Button leftIcon={<Upload className="h-4 w-4" />} onClick={onAdd}>Add files</Button>}
        />
      ) : (
        <div role="table" aria-label="Documents" aria-rowcount={files.length + 1}>
          <p className="border-b border-[var(--border-default)] px-5 py-3 text-[14px] leading-5 text-site-ink/60 sm:px-6">The files your assistant reads when it replies. Topic is optional: tag a file so the assistant uses it only for that kind of question.</p>
          <div role="row" className={cn('hidden items-center gap-x-4 border-b border-[var(--border-default)] px-5 py-3 text-[14px] text-site-ink/60 sm:px-6 lg:grid', COLS)}>
            <span role="columnheader">Name</span>
            <span role="columnheader">Topic</span>
            <span role="columnheader">Text</span>
            <span role="columnheader" className="sr-only">Actions</span>
          </div>
          <div role="rowgroup">
            {files.map((f, i) => {
              const Icon = ICON[fileKind(f.name)];
              const name = isRealUrl(f.url)
                ? <a href={f.url} target="_blank" rel="noopener noreferrer" className="block truncate rounded font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30">{f.name}</a>
                : <span className="block truncate font-medium text-site-ink2">{f.name}</span>;
              const menu = (
                <Menu
                  label={`Actions for ${f.name}`}
                  items={[
                    { key: 'view', label: 'View text', icon: <Eye />, onSelect: () => onView(i) },
                    { key: 'remove', label: 'Remove', icon: <Trash2 />, tone: 'danger', onSelect: () => void remove(i) },
                  ]}
                />
              );
              const title = <Tooltip label={f.name}>{name}</Tooltip>;
              return (
                <div key={`${f.name}#${i}`} role="row" className="border-b border-[var(--border-default)] text-[15px] last:border-b-0">
                  {/* Below 1024px: a stacked item */}
                  <div role="cell" className="space-y-2 px-5 py-3 sm:px-6 lg:hidden">
                    <div className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0 text-site-ink/60" aria-hidden="true" strokeWidth={1.75} />
                      <div className="min-w-0 flex-1 text-[16px] leading-6">{title}</div>
                      {menu}
                    </div>
                    <p className="pl-[26px] text-[14px]"><TextCell text={f.text} /></p>
                    <div className="pl-[26px]"><TopicSelect file={f} onChange={(v) => onTopic(i, v)} /></div>
                  </div>
                  {/* 1024px and up: the table row */}
                  <div className={cn('hidden min-h-[56px] items-center gap-x-4 px-5 py-2 sm:px-6 lg:grid', COLS)}>
                    <div role="cell" className="flex min-w-0 items-center gap-2.5 text-[16px] leading-6">
                      <Icon className="h-4 w-4 shrink-0 text-site-ink/60" aria-hidden="true" strokeWidth={1.75} />
                      <div className="min-w-0">{title}</div>
                    </div>
                    <div role="cell"><TopicSelect file={f} onChange={(v) => onTopic(i, v)} /></div>
                    <div role="cell" className="whitespace-nowrap"><TextCell text={f.text} /></div>
                    <div role="cell" className="flex justify-end">{menu}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}
