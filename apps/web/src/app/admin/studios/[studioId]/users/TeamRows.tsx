'use client';

// The Team table: the header and one row. Text is 15px (names 16px), rows at least 60px, like the Leads, Campaigns and Broadcasts tables.
// 1280px+ shows every column; 1024–1279px drops "Added". Below 1024px each row is a small stacked item: name and status on the first
// line, email and role on the second, the ⋯ menu on the right. Rows aren't clickable (there is no teammate page), so no hover state.

import { Clip } from '@/app/admin/leads/parts';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/datetime';
import type { StudioUser } from '@/lib/types';
import { STATUS_LABEL, callName, displayName, fullName, stateOf, type UserState } from './data';

const HEAD = 'hidden items-center gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid';
// Teammate, Email, Role, Status, (Added from 1280px), ⋯
export const COLS = 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_128px_176px_36px] xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_128px_176px_104px_36px]';

const STATE_TONE: Record<UserState, BadgeTone> = { active: 'mint', inactive: 'sand', waiting: 'butter' };
const PILL = 'h-6 px-3 text-[13px]';

export function TeamHeader() {
  return (
    <div role="row" className={cn(HEAD, COLS)}>
      <span role="columnheader">Teammate</span>
      <span role="columnheader">Email</span>
      <span role="columnheader">Role</span>
      <span role="columnheader">Status</span>
      <span role="columnheader" className="hidden xl:block">Added</span>
      <span role="columnheader" className="sr-only">Actions</span>
    </div>
  );
}

/** "Business admin" in an ink outline, a custom role in a grey pill, "—" when there is none (a platform admin has no role). */
function RolePill({ u }: { u: StudioUser }) {
  if (u.role === 'studio_admin') return <Badge tone="sand" className={cn(PILL, 'border border-site-ink2/60 bg-transparent')}>Business admin</Badge>;
  if (!u.roleName) return <span aria-label="No role" className="text-site-ink/45">—</span>;
  return <Badge tone="sand" className={cn(PILL, 'max-w-full')}><span className="min-w-0 truncate">{u.roleName}</span></Badge>;
}

export function TeamRow({ u, isYou, items, busy }: { u: StudioUser; isYou: boolean; items: MenuItem[]; busy: boolean }) {
  const state = stateOf(u);
  const name = displayName(u);
  const tile = <InitialsTile name={fullName(u) || u.username || u.email} className="h-7 w-7 rounded-[8px] text-[12px]" />;
  const you = isYou ? <Badge tone="sand" className="shrink-0 px-2 text-[12px]">You</Badge> : null;
  const status = <Badge tone={STATE_TONE[state]} className={cn(PILL, 'shrink-0')}>{STATUS_LABEL[state]}</Badge>;
  const handle = u.username ? <p className="truncate text-[14px] leading-5 text-site-ink/60">@{u.username}</p> : null;
  const added = formatDate(u.createdAt);
  const menu = items.length > 0 ? <Menu label={`Actions for ${callName(u)}`} items={items} /> : null;

  return (
    <div role="row" aria-busy={busy || undefined} className={cn('border-b border-[var(--border-default)] text-[15px] last:border-b-0', busy && 'opacity-60')}>
      {/* Below 1024px: a stacked item */}
      <div role="cell" className="flex items-start gap-3 px-4 py-3.5 lg:hidden">
        <div className="pt-0.5">{tile}</div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <div className="flex min-w-0 max-w-full items-center gap-2"><Clip text={name} className="min-w-0 text-[16px] font-medium leading-6 text-site-ink2" />{you}</div>
            {status}
          </div>
          {handle}
          <div className="flex items-center gap-2">
            <Clip text={u.email} className="min-w-0 flex-1 text-site-ink/70" />
            <div className="flex shrink-0 justify-end"><RolePill u={u} /></div>
          </div>
        </div>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center">{menu}</div>
      </div>

      {/* 1024px and up: the table row */}
      <div className={cn('hidden min-h-[60px] items-center gap-x-4 px-4 py-2 lg:grid', COLS)}>
        <div role="cell" className="flex min-w-0 items-center gap-3">
          {tile}
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2"><Clip text={name} className="min-w-0 text-[16px] font-medium leading-6 text-site-ink2" />{you}</div>
            {handle}
          </div>
        </div>
        <div role="cell" className="min-w-0"><Clip text={u.email} className="text-site-ink2" /></div>
        <div role="cell" className="min-w-0"><RolePill u={u} /></div>
        <div role="cell">{status}</div>
        <div role="cell" className="hidden whitespace-nowrap text-site-ink/70 xl:block" suppressHydrationWarning>{added}</div>
        <div role="cell" className="flex justify-end">{menu}</div>
      </div>
    </div>
  );
}
