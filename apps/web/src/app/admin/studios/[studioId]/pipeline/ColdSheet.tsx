'use client';

// Conversations that went quiet, in their own side sheet (they used to be a seventh column). Tick some and message them, or move
// one onto the board. The top bar's search filters this list too, by name and phone.
import { ChevronDown, Send, Snowflake } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { StatusPill } from '@/app/admin/leads/parts';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Menu } from '@/components/ui/Menu';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/datetime';
import { LEAD_STATUS_LABELS, type ColdLead, type LeadStatus } from '@/lib/types';
import { Avatar, stageItems } from './LeadCard';
import { coldName } from './logic';

const Pill = ({ className, children }: { className: string; children: string }) => (
  <span className={cn('inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium', className)}>{children}</span>
);

export function ColdSheet({ open, onClose, studioId, rows, search, selected, onSelected, onMessage, onMove, onOpenRow }: {
  open: boolean; onClose: () => void; studioId: string; rows: ColdLead[]; search: string;
  selected: Set<string>; onSelected: (next: Set<string>) => void; onMessage: () => void; onMove: (row: ColdLead, to: LeadStatus) => void; onOpenRow: (href: string) => void;
}) {
  const ticked = rows.filter((r) => selected.has(r.conversationId)).length;
  const all = rows.length > 0 && ticked === rows.length;
  const selectAll = useRef<HTMLInputElement>(null);
  useEffect(() => { if (selectAll.current) selectAll.current.indeterminate = ticked > 0 && !all; }, [ticked, all, open]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onSelected(next);
  };
  const toggleAll = () => {
    const next = new Set(selected);
    for (const r of rows) if (all) next.delete(r.conversationId); else next.add(r.conversationId);
    onSelected(next);
  };

  return (
    <Dialog open={open} onClose={onClose} placement="right" widthClassName="max-w-[520px] max-sm:max-w-none max-sm:!rounded-none">
      <DialogHeader title="Cold conversations" onClose={onClose} />
      <div className="shrink-0 px-5 pt-4">
        <p className="text-[14px] leading-5 text-site-ink/60">People who never replied, or stopped replying 7 or more days ago.</p>
        {search.trim() && <p className="mt-1.5 text-[13px] text-site-ink/60">Showing matches for “{search.trim()}” by name or phone</p>}
        {rows.length > 0 && (
          <div className="mt-3 flex items-center justify-between gap-3 border-b border-site-ink/[0.08] pb-3">
            <label className="flex cursor-pointer items-center gap-3 text-[14px] text-site-ink2">
              <input ref={selectAll} type="checkbox" checked={all} onChange={toggleAll} className="h-4 w-4 cursor-pointer accent-site-ink2" />
              Select all
            </label>
            <Button size="sm" disabled={ticked === 0} onClick={onMessage} leftIcon={<Send className="h-4 w-4" />}>{ticked > 0 ? `Message ${ticked}` : 'Message'}</Button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        {rows.length === 0 ? (
          <div className="grid min-h-48 place-items-center text-center">
            <div>
              <Snowflake className="mx-auto h-8 w-8 text-site-ink/40" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-3 text-[15px] text-site-ink/70">{search.trim() ? 'No cold conversations match.' : 'Nothing cold right now.'}</p>
            </div>
          </div>
        ) : (
          <ul>
            {rows.map((r) => {
              const name = coldName(r);
              const href = r.leadId ? `/admin/studios/${studioId}/leads/${r.leadId}` : `/admin/studios/${studioId}/inbox?conversationId=${encodeURIComponent(r.conversationId)}`;
              const status = r.status && r.status in LEAD_STATUS_LABELS ? (r.status as LeadStatus) : null;
              return (
                <li key={r.conversationId} onClick={() => onOpenRow(href)} className="grid cursor-pointer grid-cols-[16px_28px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-site-ink/[0.07] py-3 last:border-b-0 hover:bg-site-ink/[.02] sm:grid-cols-[16px_28px_minmax(0,1fr)_auto_auto]">
                  <input type="checkbox" aria-label={`Select ${name}`} checked={selected.has(r.conversationId)} onChange={() => toggle(r.conversationId)} onClick={(e) => e.stopPropagation()} className="col-start-1 row-span-2 row-start-1 h-4 w-4 cursor-pointer accent-site-ink2" />
                  <span className="col-start-2 row-span-2 row-start-1"><Avatar text={!r.name || /^unknown\b/i.test(r.name) ? '?' : r.name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join('')} /></span>
                  <div className="col-start-3 row-start-1 min-w-0">
                    <Link href={href} onClick={(e) => e.stopPropagation()} className="block truncate rounded text-[14px] font-medium leading-5 text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/40">{name}</Link>
                    {/* On a phone the age sits beside the number, which leaves the pills room for one line. */}
                    <p className="truncate text-[13px] leading-4 text-site-ink/60 empty:hidden">
                      {r.name?.trim() && r.phone ? r.phone : null}
                      <span className="sm:hidden" suppressHydrationWarning>{r.name?.trim() && r.phone ? ' · ' : ''}{r.lastMessageAt ? relativeTime(r.lastMessageAt) : '—'}</span>
                    </p>
                  </div>
                  {/* On a phone the pills run on under "Move to", so a pair stays on one line. */}
                  <div className="col-span-2 col-start-3 row-start-2 mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5 sm:col-span-1">
                    {status && <StatusPill status={status} />}
                    <Pill className={r.reason === 'stalled' ? 'bg-site-butter text-site-ink2' : 'bg-site-ink/[.07] text-site-ink2'}>{r.reason === 'stalled' ? 'Stopped replying' : 'Never replied'}</Pill>
                    {!r.leadId && <Pill className="bg-site-sky text-site-ink2">Imported</Pill>}
                  </div>
                  <span className="col-start-4 row-span-2 row-start-1 hidden text-[13px] tabular-nums text-site-ink/60 sm:block" suppressHydrationWarning>{r.lastMessageAt ? relativeTime(r.lastMessageAt) : '—'}</span>
                  {/* The menu's own clicks (its list is drawn elsewhere on the page) must not open the row. */}
                  <div className="col-start-4 row-start-1 sm:col-start-5 sm:row-span-2" onClick={(e) => e.stopPropagation()}>
                    <Menu
                      label={`Move ${name} to`} items={stageItems((to) => onMove(r, to))}
                      trigger={<Button variant="secondary" size="sm" aria-label={`Move ${name} to`} rightIcon={<ChevronDown className="h-4 w-4" />}>Move to</Button>}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="shrink-0 border-t border-site-ink/[0.07] px-5 py-3 text-[13px] leading-4 text-site-ink/60">Moving someone adds them to the pipeline. People without a lead get one.</p>
    </Dialog>
  );
}
