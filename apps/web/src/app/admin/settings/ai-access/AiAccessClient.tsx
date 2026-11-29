'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, ChevronLeft, ChevronRight, Search, ToggleLeft, X } from 'lucide-react';
import { PLAN_LABEL } from '@/app/admin/payments/lib';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import { Switch } from '@/components/ui/Switch';
import { Tabs } from '@/components/ui/Tabs';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { brandInitials } from '@/lib/color';
import { setAiAccess, useAiAccess } from '@/lib/useAiAccess';
import { ChartTips } from '../../studios/ChartTips';
import { SectionHeader } from '../SectionHeader';

export type Filter = 'all' | 'on' | 'off';
export interface Business { id: string; name: string; slug: string; logoUrl: string; open: boolean; plan: string; aiOn: boolean }

const PAGE_SIZE = 50;
const th = 'h-9 pr-3 font-normal';

export function AiAccessClient({ businesses, filter, demo }: { businesses: Business[]; filter: Filter; demo: string }) {
  // What was saved from this table (id -> value). A row shows the shared AI-access state; the counts, tabs and the
  // header read this, so they follow a switch as soon as it is saved.
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [filter]);

  const isOn = (b: Business) => saved[b.id] ?? b.aiOn;
  const onCount = businesses.filter(isOn).length;
  const needle = query.trim().toLowerCase();
  const rows = businesses.filter(
    (b) => (filter === 'all' || (filter === 'on') === isOn(b)) && (!needle || b.name.toLowerCase().includes(needle) || b.slug.toLowerCase().includes(needle)),
  );
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;

  const href = (f: Filter) => {
    const p = new URLSearchParams();
    if (f !== 'all') p.set('filter', f);
    if (demo) p.set('demo', demo);
    const qs = p.toString();
    return `/admin/settings/ai-access${qs ? `?${qs}` : ''}`;
  };
  const tab = (key: Filter, label: string, count: number) => ({ key, label, count, href: href(key) });

  return (
    <>
      <SectionHeader title="AI access" right={<span className="text-[14px] tabular-nums text-[var(--text-secondary)]">{onCount} of {businesses.length} on</span>}>
        Turn AI replies on or off for each business.
      </SectionHeader>

      <Card>
        {businesses.length === 0 ? (
          <EmptyState icon={<Building2 />} title="No businesses yet" description="Businesses you add show up here, each with its own AI replies switch." />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Tabs
                label="Filter businesses"
                value={filter}
                items={[tab('all', 'All', businesses.length), tab('on', 'On', onCount), tab('off', 'Off', businesses.length - onCount)]}
              />
              <TextField
                fieldSize="dense"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setPage(1); }}
                placeholder="Search businesses"
                aria-label="Search businesses"
                autoComplete="off"
                shellClassName="w-full sm:w-[260px]"
                prefix={<Search className="ml-3 h-3.5 w-3.5 shrink-0 text-zinc-400" />}
                suffix={query ? <IconButton label="Clear search" className="mr-1" onClick={() => { setQuery(''); setPage(1); }}><X /></IconButton> : undefined}
              />
            </div>

            {rows.length === 0 ? (
              <EmptyState
                icon={<Search />}
                title="No businesses match"
                description="Try a different search, or another tab."
                action={query ? <Button variant="secondary" size="sm" onClick={() => setQuery('')}>Clear search</Button> : undefined}
              />
            ) : (
              <ChartTips className="mt-3">
                <table className="w-full border-collapse text-left text-[14px] text-[var(--text-primary)]">
                  <thead>
                    <tr className="text-[14px] text-[var(--text-secondary)]">
                      <th scope="col" className={`${th} w-[46%]`}>Business</th>
                      <th scope="col" className={`${th} hidden w-[16%] sm:table-cell`}>Status</th>
                      <th scope="col" className={`${th} hidden sm:table-cell`}>Plan</th>
                      <th scope="col" className="h-9 text-right font-normal">AI replies</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(first, first + PAGE_SIZE).map((b) => (
                      <Row key={b.id} b={b} onSaved={(enabled) => setSaved((s) => ({ ...s, [b.id]: enabled }))} />
                    ))}
                  </tbody>
                </table>
              </ChartTips>
            )}

            {rows.length > PAGE_SIZE && (
              <div className="mt-3 flex items-center justify-between gap-3 text-[14px] text-[var(--text-secondary)]">
                <span>Showing {first + 1}–{Math.min(first + PAGE_SIZE, rows.length)} of {rows.length}</span>
                <span className="flex items-center gap-1">
                  <IconButton label="Previous page" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft /></IconButton>
                  <IconButton label="Next page" disabled={current === pages} onClick={() => setPage(current + 1)}><ChevronRight /></IconButton>
                </span>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}

function Row({ b, onSaved }: { b: Business; onSaved: (enabled: boolean) => void }) {
  const router = useRouter();
  const shared = useAiAccess(b.id, b.aiOn);
  // The value being saved: shown right away, dropped again (so the switch snaps back) if the save fails.
  const [pending, setPending] = useState<boolean | null>(null);

  async function change(next: boolean) {
    if (pending !== null) return;
    if (!next && !(await confirmDialog({
      title: `Turn off AI replies for ${b.name}?`,
      message: 'New messages will wait for a person to reply.',
      confirmLabel: 'Turn off',
      tone: 'danger',
      icon: ToggleLeft,
    }))) return;
    setPending(next);
    try {
      await api(`/api/v1/admin/studios/${b.id}/ai-access`, { method: 'PATCH', json: { enabled: next } });
      setAiAccess(b.id, next);
      onSaved(next);
      toast(`AI replies ${next ? 'on' : 'off'} for ${b.name}`);
      router.refresh(); // the settings rail's "x of y on"
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : 'Couldn’t update AI replies.', 'error');
    } finally {
      setPending(null);
    }
  }

  const long = b.name.length > 30 || b.slug.length > 30;
  return (
    <tr className="h-12 border-t border-[var(--border-default)]">
      <td className="max-w-0 pr-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-site-sand text-[13px] font-medium text-site-ink2">
            {b.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.logoUrl} alt="" className="h-full w-full object-cover" />
            ) : brandInitials(b.name)}
          </span>
          <div className="min-w-0" data-tip={long ? `${b.name}\n/${b.slug}` : undefined}>
            <div className="truncate font-medium leading-4">{b.name}</div>
            <div className="truncate font-mono text-[13px] leading-4 text-[var(--text-secondary)]">/{b.slug}</div>
          </div>
        </div>
      </td>
      <td className="hidden pr-3 sm:table-cell"><Badge size="md" tone={b.open ? 'success' : 'neutral'}>{b.open ? 'Open' : 'Closed'}</Badge></td>
      <td className="hidden whitespace-nowrap pr-3 sm:table-cell">{PLAN_LABEL[b.plan] ?? '—'}</td>
      <td className="text-right">
        <Switch checked={pending ?? shared} onChange={change} loading={pending !== null} label={`AI replies for ${b.name}`} />
      </td>
    </tr>
  );
}
