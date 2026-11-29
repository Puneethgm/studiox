'use client';

// A business's team in one table card: search (name, email, username) and a status filter on top, 25 per page below. The page holds the
// whole team and filters in the browser; the filters and page live in the URL (?q=&status=&page=). Per teammate, the ⋯ menu turns sign-in
// off or on (off asks first; on is immediate) and removes them (asks first). Every result is a toast; nothing uses alert or confirm.
// The list comes from the server page and the writes are Server Actions that revalidate it, so what a write changes is what shows next.

import { Plus, Power, Search, UserX, Users as UsersIcon } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { setParams, useSearchText } from '@/app/admin/campaigns/parts';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { TextField } from '@/components/ui/Field';
import type { MenuItem } from '@/components/ui/Menu';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import type { Permission, StudioRole, StudioUser } from '@/lib/types';
import { deactivateStudioUser, setUserActive } from './actions';
import { AddTeammateDialog } from './AddTeammateDialog';
import {
  PAGE_SIZE, STATUS_OPTIONS, applyFilters, callName, canRemove, canToggleSignIn, countLabel, lastPage, pageOf, parseFilters, parsePage, removeBlock, summarize, turnOffBlock,
  type StatusFilter,
} from './data';
import { TeamHeader, TeamRow } from './TeamRows';

export function UsersClient({ studioId, users, roles, permissions, meId }: { studioId: string; users: StudioUser[]; roles: StudioRole[]; permissions: Permission[]; meId: string | null }) {
  const sp = useSearchParams();
  const f = useMemo(() => parseFilters((k) => sp.get(k)), [sp]);
  const [text, setText] = useSearchText(f.q); // debounced → ?q=
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const noRoles = roles.length === 0;
  const sum = useMemo(() => summarize(users), [users]);
  const filtered = useMemo(() => applyFilters(users, f), [users, f]);
  const requested = parsePage(sp.get('page'));
  const page = Math.min(requested, lastPage(filtered.length));
  const rows = pageOf(filtered, page);
  const filtering = f.status !== 'all' || f.q !== '';
  const onlyYou = !!meId && users.length > 0 && users.every((u) => u.id === meId);

  // An out-of-range page (a bad link, or the last row of the last page was just removed) goes to the last real one.
  useEffect(() => { if (page !== requested) setParams({ page: page > 1 ? String(page) : null }, true); }, [page, requested]);

  function clearFilters() { setText(''); setParams({ status: null, q: null }); }

  /** Runs one write for one teammate: one at a time per teammate, a toast for the result, and never an unhandled failure. */
  async function run(u: StudioUser, write: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string, failed: string) {
    if (busy.has(u.id)) return;
    setBusy((s) => new Set(s).add(u.id));
    try {
      const r = await write();
      if (r.ok) toast(done); else toast(r.error, 'error');
    } catch {
      toast(failed, 'error');
    } finally {
      setBusy((s) => { const n = new Set(s); n.delete(u.id); return n; });
    }
  }

  async function turnOff(u: StudioUser) {
    const name = callName(u);
    if (!(await confirmDialog({
      title: `Turn off sign-in for ${name}?`, message: 'They won’t be able to sign in until you turn it back on. Nothing is deleted.',
      confirmLabel: 'Turn off sign-in', icon: Power,
    }))) return;
    await run(u, () => setUserActive(studioId, u.id, false), `Sign-in turned off for ${name}`, 'Couldn’t turn sign-in off. Try again.');
  }
  const turnOn = (u: StudioUser) => run(u, () => setUserActive(studioId, u.id, true), 'Sign-in turned on', 'Couldn’t turn sign-in on. Try again.');
  async function remove(u: StudioUser) {
    const name = callName(u);
    if (!(await confirmDialog({
      title: `Remove ${name} from the team?`, message: 'This can’t be undone. Their past activity stays.',
      confirmLabel: 'Remove from team', tone: 'danger', destructive: true, icon: UserX,
    }))) return;
    await run(u, () => deactivateStudioUser(studioId, u.id), `${name} removed`, 'Couldn’t remove the teammate. Try again.');
  }

  /** The ⋯ menu for one row. Turning sign-in off is refused for yourself and for the last active admin; removing is hidden for admins. */
  function menuFor(u: StudioUser): MenuItem[] {
    const items: MenuItem[] = [];
    if (canToggleSignIn(u)) {
      const block = u.active ? turnOffBlock(u, users, meId) : null;
      items.push(u.active
        ? { key: 'off', label: 'Turn off sign-in', icon: <Power />, disabled: !!block, title: block ?? undefined, onSelect: () => void turnOff(u) }
        : { key: 'on', label: 'Turn on sign-in', icon: <Power />, onSelect: () => void turnOn(u) });
    }
    // Your own row shows "Remove from team" disabled (with the reason) even though it's an admin row; other admins' rows don't offer it.
    const own = removeBlock(u, meId);
    if (canRemove(u) || own) {
      if (items.length) items.push({ key: 'sep', separator: true });
      items.push({ key: 'remove', label: 'Remove from team', icon: <UserX />, tone: 'danger', disabled: !!own, title: own ?? undefined, onSelect: () => void remove(u) });
    }
    return items;
  }

  const add = (
    <Button aria-label="Add teammate" disabled={noRoles} leftIcon={<Plus className="h-[18px] w-[18px]" />} className="px-2.5 sm:px-4" onClick={() => setAdding(true)}>
      <span className="hidden sm:inline">Add teammate</span>
    </Button>
  );

  return (
    <div className="space-y-6 pb-4">
      <HeaderActions>
        {noRoles ? <Tooltip label="Create a role first"><span className="inline-flex">{add}</span></Tooltip> : add}
      </HeaderActions>

      <div className="space-y-1 px-2 pt-6">
        <p className="text-[14px] leading-5 text-site-ink/60">Add teammates and give each one a role. They get a welcome email with a temporary password, then set their own the first time they sign in.</p>
        {noRoles && (
          <p className="text-[14px] leading-5">
            <Link href={`/admin/studios/${studioId}/roles`} className="rounded text-site-ink/60 underline underline-offset-2 outline-none hover:text-site-ink2 focus-visible:ring-2 focus-visible:ring-site-ink/30">
              Create a role first. Roles decide what a teammate can see.
            </Link>
          </p>
        )}
        {users.length > 0 && <p className="text-[15px] leading-6 text-site-ink/70">{countLabel(sum.total)} · {sum.active.toLocaleString('en-US')} active</p>}
      </div>

      <Card noPadding>
        {users.length === 0 ? (
          <EmptyState
            icon={<SiteIcon icon={UsersIcon} className="h-9 w-9 dark:text-zinc-100" />}
            title="You’re the only one here."
            description="Add a teammate to share the work."
            action={noRoles ? undefined : <Button onClick={() => setAdding(true)} leftIcon={<Plus className="h-4 w-4" />}>Add teammate</Button>}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2.5 p-4">
              <TextField
                type="search" aria-label="Search teammates" placeholder="Search name, email or username" fieldSize="lg"
                shellClassName="w-full text-[15px] sm:w-[320px]" prefix={<Search className="ml-3.5 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />}
                value={text} onChange={(e) => setText(e.target.value)}
              />
              <Select aria-label="Status" fieldSize="lg" className="w-auto min-w-[216px] text-[15px] font-medium max-sm:w-full" value={f.status} onChange={(e) => setParams({ status: e.target.value === 'all' ? null : (e.target.value as StatusFilter) })}>
                {STATUS_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </Select>
              {filtering && <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>}
            </div>

            <div role="table" aria-label="Team" aria-rowcount={filtered.length + 1} className="border-t border-[var(--border-default)]">
              <TeamHeader />
              <div role="rowgroup">
                {rows.length === 0 ? (
                  <EmptyState title="No teammates match these filters." description="Try a different search or status." action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                ) : rows.map((u) => <TeamRow key={u.id} u={u} isYou={!!meId && u.id === meId} items={menuFor(u)} busy={busy.has(u.id)} />)}
              </div>
              {onlyYou && !filtering && (
                <p className="border-t border-[var(--border-default)] px-4 py-8 text-center text-[15px] text-site-ink/60">You’re the only one here. Add a teammate to share the work.</p>
              )}
            </div>

            {rows.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={filtered.length} pageSize={PAGE_SIZE} page={page} /></div>}
          </>
        )}
      </Card>

      {adding && <AddTeammateDialog studioId={studioId} roles={roles} permissions={permissions} onClose={() => setAdding(false)} />}
    </div>
  );
}
