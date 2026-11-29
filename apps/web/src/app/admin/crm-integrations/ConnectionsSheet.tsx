'use client';

// "Businesses on Glofox": every business connected to one CRM (or, with kind 'none', every business that isn't), in a
// 560px sheet: search, sort by name or date, 25 per page. Pages come from the bulk endpoint when it exists, otherwise
// from the per-business checks (store.queryConnections decides).

import * as Popover from '@radix-ui/react-popover';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, MoreHorizontal, Search, Unlink } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/datetime';
import { PAGE_SIZE, fmt, type ConnRow, type PageQuery } from './crm-data';
import { useCrm } from './store';
import { InitialsTile, Sheet, focusConnectCard } from './ui-bits';

export type SheetTarget = { kind: 'crm'; id: string } | { kind: 'none' };

export function ConnectionsSheet({ target, onClose }: { target: SheetTarget | null; onClose: () => void }) {
  // Mounted only while open, so every open starts at page 1 with an empty search.
  return target ? <Body target={target} onClose={onClose} /> : null;
}

function Body({ target, onClose }: { target: SheetTarget; onClose: () => void }) {
  const { providers, api, v } = useCrm();
  const crm = target.kind === 'crm' ? providers.find((p) => p.id === target.id) : undefined;
  const none = target.kind === 'none';
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<PageQuery['sort']>('name');
  const [dir, setDir] = useState<PageQuery['dir']>('asc');
  const [data, setData] = useState<{ rows: ConnRow[]; total: number } | null | undefined>(undefined); // undefined = loading, null = unavailable
  const latest = useRef(0);

  // Debounce typing, and go back to page 1 when the search changes.
  useEffect(() => {
    const t = setTimeout(() => { setQ(text); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [text]);

  // `v` changes after every connect / disconnect, so the list reloads itself.
  useEffect(() => {
    const id = ++latest.current;
    void api.queryConnections({ crmProviderId: none ? 'none' : target.kind === 'crm' ? target.id : '', q, page, sort, dir }).then((r) => { if (id === latest.current) setData(r); });
  }, [api, none, target, q, page, sort, dir, v]);

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const toggle = (s: PageQuery['sort']) => { if (s === sort) setDir((d) => (d === 'asc' ? 'desc' : 'asc')); else { setSort(s); setDir('asc'); } setPage(1); };

  async function disconnect(row: ConnRow) {
    if (!crm) return;
    const ok = await confirmDialog({ title: `Disconnect ${row.studioName} from ${crm.name}?`, message: 'New leads stop syncing to the CRM.', confirmLabel: 'Disconnect', destructive: true, icon: Unlink });
    if (!ok) return;
    const r = await api.disconnect(row.studioId, crm.id);
    toast(r.ok ? `${row.studioName} disconnected from ${crm.name}` : r.error, r.ok ? 'success' : 'error');
  }

  const title = none ? 'Businesses not connected' : `Businesses on ${crm?.name ?? 'this CRM'}`;
  return (
    <Sheet
      open onClose={onClose} title={title} wide
      footer={data ? (
        <div className="flex w-full items-center justify-between gap-3">
          <p className="text-[14px] text-site-ink/60" aria-live="polite">{total === 0 ? '0 businesses' : `${fmt(from)}–${fmt(Math.min(page * PAGE_SIZE, total))} of ${fmt(total)}`}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}>Previous</Button>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} rightIcon={<ChevronRight className="h-3.5 w-3.5" />}>Next</Button>
          </div>
        </div>
      ) : undefined}
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-site-ink/45" aria-hidden="true" />
        <Input aria-label="Search businesses" type="search" className="pl-10" placeholder="Search businesses" value={text} onChange={(e) => setText(e.target.value)} />
      </div>

      {data === null ? (
        <p className="mt-6 rounded-[14px] bg-site-ink/[.04] px-4 py-5 text-[15px] leading-5 text-site-ink/70">The business list needs the connections endpoint. It isn’t available yet.</p>
      ) : (
        <table className="mt-4 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-site-ink/[0.07] text-[13px] text-site-ink/60">
              <SortTh label="Business" active={sort === 'name'} dir={dir} onClick={() => toggle('name')} />
              {!none && <SortTh label="Connected since" active={sort === 'connectedAt'} dir={dir} onClick={() => toggle('connectedAt')} className="w-[148px]" />}
              <th className="w-[84px] py-2 text-right font-normal"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {data === undefined && Array.from({ length: 8 }, (_, i) => (
              <tr key={i} aria-hidden="true"><td colSpan={none ? 2 : 3} className="py-1.5"><div className="h-10 animate-pulse rounded-[10px] bg-site-ink/[.05]" /></td></tr>
            ))}
            {data?.rows.map((r) => (
              <tr key={r.studioId} className="border-b border-site-ink/[0.05] last:border-0">
                <td className="py-2 pr-3">
                  <Link href={`/admin/studios/${r.studioId}`} className="flex min-w-0 items-center gap-2.5 rounded text-[15px] font-medium text-site-ink2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">
                    <InitialsTile name={r.studioName} className="h-8 w-8 rounded-[8px] text-[12px]" />
                    <span className="truncate">{r.studioName}</span>
                  </Link>
                </td>
                {!none && <td className="py-2 pr-3 text-[14px] text-site-ink/70">{r.connectedAt ? formatDate(r.connectedAt) : '—'}</td>}
                <td className="py-2 text-right">
                  {none ? (
                    <Button size="sm" variant="secondary" onClick={() => { api.pickStudio(r.studioId); onClose(); focusConnectCard(); }}>Connect</Button>
                  ) : (
                    <RowMenu label={`Actions for ${r.studioName}`} onDisconnect={() => disconnect(r)} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && data.rows.length === 0 && <p className="py-10 text-center text-[15px] text-site-ink/60">{q ? `No businesses match “${q}”` : none ? 'Every business is connected' : 'No businesses are connected yet'}</p>}
    </Sheet>
  );
}

function SortTh({ label, active, dir, onClick, className }: { label: string; active: boolean; dir: 'asc' | 'desc'; onClick: () => void; className?: string }) {
  const Arrow = dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={cn('py-2 pr-3 font-normal', className)}>
      <button type="button" onClick={onClick} className={cn('inline-flex items-center gap-1 rounded text-[13px] hover:text-site-ink2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30', active && 'font-medium text-site-ink2')}>
        {label}
        {active && <Arrow className="h-3 w-3" aria-hidden="true" />}
      </button>
    </th>
  );
}

function RowMenu({ label, onDisconnect }: { label: string; onDisconnect: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" aria-label={label} className="grid h-8 w-8 place-items-center rounded-full text-site-ink/70 transition-colors hover:bg-site-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30"><MoreHorizontal className="h-4 w-4" /></button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={4} collisionPadding={12} className="z-[140] w-44 rounded-[12px] border border-site-ink/[0.07] bg-white p-1.5 shadow-card-hover">
          <button type="button" onClick={() => { setOpen(false); onDisconnect(); }} className="flex h-9 w-full items-center gap-2 rounded-[8px] px-2.5 text-left text-[15px] text-red-600 hover:bg-red-50 focus-visible:bg-red-50 focus-visible:outline-none">
            <Unlink className="h-4 w-4" aria-hidden="true" />Disconnect
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
