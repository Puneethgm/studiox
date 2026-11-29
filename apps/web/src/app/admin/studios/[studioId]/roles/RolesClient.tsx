'use client';

// A business's roles in one table card: per role its name and description, the access it grants (grey chips), how many active teammates
// hold it, and whether it is on. The ⋯ menu edits (a right-hand sheet), turns the role off or on (off asks first; on is immediate) and
// deletes (asks first). "Compare" swaps the table for a matrix of roles by sections. Every result is a toast; nothing uses alert or confirm.
// The roles come from the server page and the writes are Server Actions that revalidate it, so what a write changes is what shows next.

import { Pencil, Plus, Power, ShieldCheck, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { setParams } from '@/app/admin/campaigns/parts';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import type { MenuItem } from '@/components/ui/Menu';
import { Tabs } from '@/components/ui/Tabs';
import { toast } from '@/components/ui/toast';
import { permissionSections } from '@/lib/permissionCatalog';
import type { Permission, StudioRole } from '@/lib/types';
import { deleteRole, setRoleActive } from './actions';
import { CompareMatrix } from './CompareMatrix';
import { deleteMessage, nameList, parseView, plural, summarize, turnOffMessage, withKeys, type View } from './data';
import { RoleHeader, RoleRow } from './RoleRows';
import { RoleSheet } from './RoleSheet';

/** The teammates a confirm is about, under its sentence. */
const Affected = ({ names }: { names: string[] }) => (names.length > 0 ? <span className="mt-2 block break-words text-site-ink2">{nameList(names)}</span> : null);

export function RolesClient({ studioId, roles, holders, permissions }: { studioId: string; roles: StudioRole[]; holders: Record<string, string[]>; permissions: Permission[] }) {
  const sp = useSearchParams();
  const view = parseView(sp.get('view'));
  const [sheet, setSheet] = useState<{ role: StudioRole | null } | null>(null); // null = closed; { role: null } = a new role
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const sections = useMemo(() => permissionSections(permissions), [permissions]);
  const compareRows = useMemo(() => withKeys(sections, roles.flatMap((r) => r.permissionKeys)), [sections, roles]);
  const sum = useMemo(() => summarize(roles, holders), [roles, holders]);

  /** Runs one write for one role: one at a time per role, a toast for the result, and never an unhandled failure. */
  async function run(r: StudioRole, write: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string, failed: string) {
    if (busy.has(r.id)) return;
    setBusy((s) => new Set(s).add(r.id));
    try {
      const res = await write();
      if (res.ok) toast(done); else toast(res.error, 'error');
    } catch {
      toast(failed, 'error');
    } finally {
      setBusy((s) => { const n = new Set(s); n.delete(r.id); return n; });
    }
  }

  async function turnOff(r: StudioRole) {
    const names = holders[r.id] ?? [];
    if (!(await confirmDialog({
      title: `Turn off ${r.name}?`, message: <>{turnOffMessage(names.length)}<Affected names={names} /></>,
      confirmLabel: 'Turn off', icon: Power,
    }))) return;
    await run(r, () => setRoleActive(studioId, r.id, false), 'Role turned off', 'Couldn’t turn the role off. Try again.');
  }
  const turnOn = (r: StudioRole) => run(r, () => setRoleActive(studioId, r.id, true), 'Role turned on', 'Couldn’t turn the role on. Try again.');
  async function remove(r: StudioRole) {
    const names = holders[r.id] ?? [];
    if (!(await confirmDialog({
      title: `Delete ${r.name}?`, message: <>{deleteMessage(names.length)}<Affected names={names} /></>,
      confirmLabel: 'Delete role', tone: 'danger', destructive: true, icon: Trash2,
    }))) return;
    await run(r, () => deleteRole(studioId, r.id), 'Role deleted', 'Couldn’t delete the role. Try again.');
  }

  function menuFor(r: StudioRole): MenuItem[] {
    return [
      { key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => setSheet({ role: r }) },
      r.active
        ? { key: 'off', label: 'Turn off', icon: <Power />, onSelect: () => void turnOff(r) }
        : { key: 'on', label: 'Turn on', icon: <Power />, onSelect: () => void turnOn(r) },
      { key: 'sep', separator: true },
      { key: 'delete', label: 'Delete', icon: <Trash2 />, tone: 'danger', onSelect: () => void remove(r) },
    ];
  }

  const add = (
    <Button aria-label="Add role" leftIcon={<Plus className="h-[18px] w-[18px]" />} className="px-2.5 sm:px-4" onClick={() => setSheet({ role: null })}>
      <span className="hidden sm:inline">Add role</span>
    </Button>
  );

  return (
    <div className="space-y-6 pb-4">
      <HeaderActions>{add}</HeaderActions>

      <div className="space-y-1 px-2 pt-6">
        <p className="text-[14px] leading-5 text-site-ink/60">A role decides which parts of the workspace a teammate can see.</p>
        {roles.length > 0 && (
          <p className="text-[15px] leading-6 text-site-ink/70">
            {plural(sum.roles, 'role')} ·{' '}
            <Link href={`/admin/studios/${studioId}/users`} className="rounded underline underline-offset-2 outline-none hover:text-site-ink2 focus-visible:ring-2 focus-visible:ring-site-ink/30">{plural(sum.teammates, 'teammate')}</Link>
          </p>
        )}
      </div>

      <Card noPadding>
        {roles.length === 0 ? (
          <EmptyState
            icon={<SiteIcon icon={ShieldCheck} className="h-9 w-9 dark:text-zinc-100" />}
            title="No roles yet."
            description="Create one, then add teammates to it."
            action={<Button onClick={() => setSheet({ role: null })} leftIcon={<Plus className="h-4 w-4" />}>Add role</Button>}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2.5 p-4">
              <Tabs<View> size="lg" label="View" value={view} onChange={(k) => setParams({ view: k === 'compare' ? 'compare' : null }, true)} items={[{ key: 'list', label: 'List' }, { key: 'compare', label: 'Compare' }]} />
            </div>
            {view === 'compare' ? (
              <CompareMatrix roles={roles} sections={compareRows} />
            ) : (
              <div role="table" aria-label="Roles" aria-rowcount={roles.length + 1} className="border-t border-[var(--border-default)]">
                <RoleHeader />
                <div role="rowgroup">
                  {roles.map((r) => <RoleRow key={r.id} role={r} sections={sections} holders={holders[r.id]?.length ?? 0} items={menuFor(r)} busy={busy.has(r.id)} />)}
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {sheet && <RoleSheet key={sheet.role?.id ?? 'new'} studioId={studioId} role={sheet.role} sections={sections} onClose={() => setSheet(null)} />}
    </div>
  );
}
