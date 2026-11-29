'use client';

// The Roles table: the header and one row. Text is 15px (names 16px), rows at least 60px, like the Team, Leads and Campaigns tables.
// 1024px and up shows every column; below 1024px each row is a small stacked item: name and status on the first line, the description,
// the access chips, then how many teammates hold the role, with the ⋯ menu on the right. Rows aren't clickable (a role opens from its
// ⋯ menu), so no hover state.

import { Clip } from '@/app/admin/leads/parts';
import { Badge } from '@/components/ui/Badge';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import type { PermissionSection } from '@/lib/permissionCatalog';
import type { StudioRole } from '@/lib/types';
import { chipsFor, plural } from './data';

const HEAD = 'hidden items-center gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid';
// Role, Access, Teammates, Status, ⋯
export const COLS = 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.9fr)_96px_88px_36px]';
const PILL = 'h-6 px-3 text-[13px]';

export function RoleHeader() {
  return (
    <div role="row" className={cn(HEAD, COLS)}>
      <span role="columnheader">Role</span>
      <span role="columnheader">Access</span>
      <span role="columnheader">Teammates</span>
      <span role="columnheader">Status</span>
      <span role="columnheader" className="sr-only">Actions</span>
    </div>
  );
}

/** Up to four grey chips with the catalog's labels, then "+n" (the whole list is in a tooltip). "No access" when the role grants nothing. */
function AccessChips({ sections, keys }: { sections: PermissionSection[]; keys: string[] }) {
  if (keys.length === 0) return <span className="text-site-ink/60">No access</span>;
  const { shown, hidden } = chipsFor(sections, keys);
  const chips = (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((label) => <Badge key={label} tone="sand" className={cn(PILL, 'max-w-full')}><span className="min-w-0 truncate">{label}</span></Badge>)}
      {hidden.length > 0 && <Badge tone="sand" role="img" aria-label={`${hidden.length} more: ${hidden.join(', ')}`} className={PILL}>+{hidden.length}</Badge>}
    </div>
  );
  if (hidden.length === 0) return chips;
  return <Tooltip label={[...shown, ...hidden].map((label) => <span key={label} className="block">{label}</span>)}>{chips}</Tooltip>;
}

export function RoleRow({ role, sections, holders, items, busy }: { role: StudioRole; sections: PermissionSection[]; holders: number; items: MenuItem[]; busy: boolean }) {
  const status = <Badge tone={role.active ? 'mint' : 'sand'} className={cn(PILL, 'shrink-0')}>{role.active ? 'Active' : 'Off'}</Badge>;
  const description = role.description?.trim() ? <Clip text={role.description} className="text-[14px] leading-5 text-site-ink/60" /> : null;
  const menu = <Menu label={`Actions for ${role.name}`} items={items} />;
  const count = <span className={cn('tabular-nums', holders === 0 && 'text-site-ink/45')}>{holders}</span>;

  return (
    <div role="row" aria-busy={busy || undefined} className={cn('border-b border-[var(--border-default)] text-[15px] last:border-b-0', busy && 'opacity-60')}>
      {/* Below 1024px: a stacked item */}
      <div role="cell" className="flex items-start gap-3 px-4 py-3.5 lg:hidden">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <div className="min-w-0 max-w-full"><Clip text={role.name} className="text-[16px] font-medium leading-6 text-site-ink2" /></div>
            {status}
          </div>
          {description}
          <AccessChips sections={sections} keys={role.permissionKeys} />
          <p className="text-[14px] leading-5 text-site-ink/60">{plural(holders, 'teammate')}</p>
        </div>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center">{menu}</div>
      </div>

      {/* 1024px and up: the table row */}
      <div className={cn('hidden min-h-[60px] items-center gap-x-4 px-4 py-3 lg:grid', COLS)}>
        <div role="cell" className="min-w-0">
          <Clip text={role.name} className="text-[16px] font-medium leading-6 text-site-ink2" />
          {description}
        </div>
        <div role="cell" className="min-w-0"><AccessChips sections={sections} keys={role.permissionKeys} /></div>
        <div role="cell" className="text-[16px] text-site-ink2">{count}</div>
        <div role="cell">{status}</div>
        <div role="cell" className="flex justify-end">{menu}</div>
      </div>
    </div>
  );
}
