'use client';

import { Pause, ShieldOff } from 'lucide-react';
import { useId, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { FieldError } from '@/components/ui/Label';
import { Switch } from '@/components/ui/Switch';
import { toast } from '@/components/ui/toast';
import type { Role } from '@/lib/types';
import { useSaveStudio, type GeneralStudio } from './useSaveStudio';

type Key = 'active' | 'managedBy1Hero';

/** Same row as the shared SwitchRow, plus a spinner on the switch while the change is being saved. */
function AccessRow({ title, description, checked, loading, onChange }: { title: string; description: string; checked: boolean; loading: boolean; onChange: (next: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-[15px] font-medium text-[var(--text-primary)]">{title}</span>
        <span className="mt-0.5 block text-[14px] leading-snug text-[var(--text-secondary)]">{description}</span>
      </label>
      <Switch id={id} checked={checked} loading={loading} onChange={onChange} />
    </div>
  );
}

/**
 * Two switches that change who can reach the business, so turning either off asks first.
 * "Business is active" is for platform super admins only, so a business admin can't lock their own team out
 * (the old Settings showed it to everyone; whether the API refuses a business admin is unverified).
 * "Platform admins can help manage this business" is for business admins and super admins. Staff see neither, so no card.
 */
export function AccessCard({ studio, role }: { studio: GeneralStudio; role: Role }) {
  const save = useSaveStudio(studio);
  const [state, setState] = useState<Record<Key, boolean>>({ active: studio.active, managedBy1Hero: !!studio.managedBy1Hero });
  const [busy, setBusy] = useState<Key | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canPause = role === 'super_admin';
  const canShare = role !== 'studio_staff';
  if (!canPause && !canShare) return null;

  async function toggle(key: Key, next: boolean) {
    if (busy) return;
    setError(null);
    if (!next) {
      const ok = await confirmDialog(key === 'active'
        ? { title: `Pause ${studio.name}?`, message: 'Its public forms stop accepting enquiries and its team is locked out until you turn it back on.', confirmLabel: 'Pause business', tone: 'danger', destructive: true, icon: Pause }
        : { title: 'Turn off platform admin access?', message: 'Platform admins will no longer be able to open this business.', confirmLabel: 'Turn off', tone: 'danger', destructive: true, icon: ShieldOff });
      if (!ok) return;
    }
    setBusy(key);
    const res = await save(key === 'active' ? { active: next } : { managedBy1Hero: next });
    setBusy(null);
    if (!res.ok) { setError(res.error); return; }
    setState((s) => ({ ...s, [key]: next }));
    toast(key === 'active' ? (next ? 'Business is active again' : 'Business paused') : (next ? 'Platform admins can help manage this business' : 'Platform admins can no longer open this business'));
  }

  return (
    <Card title="Access" serifTitle>
      <div className="divide-y divide-[var(--border-default)]">
        {canPause && (
          <AccessRow title="Business is active" description="Inactive businesses stop accepting public form submissions." checked={state.active} loading={busy === 'active'} onChange={(n) => toggle('active', n)} />
        )}
        {canShare && (
          <AccessRow title="Platform admins can help manage this business" description="Platform admins can open this business to help you. Turn off to restrict access." checked={state.managedBy1Hero} loading={busy === 'managedBy1Hero'} onChange={(n) => toggle('managedBy1Hero', n)} />
        )}
      </div>
      {error && <div role="alert"><FieldError message={error} /></div>}
    </Card>
  );
}
