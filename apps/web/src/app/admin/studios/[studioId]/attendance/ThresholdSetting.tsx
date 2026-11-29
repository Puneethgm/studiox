'use client';

// The caption under "Regular customers" ("8 or more visits this plan period") and its grey "Edit" link, which opens a small
// popover: a whole number of at least 1. Enter saves, Esc or Cancel closes without saving. Saved by a Server Action; the page
// then re-reads, so the count and the caption update. `onOpenChange` lets the page pause its 60 second refresh while it is open.

import * as Popover from '@radix-ui/react-popover';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { toast } from '@/components/ui/toast';
import { saveThreshold } from './actions';

const MESSAGE = 'Enter a whole number of 1 or more.';

export function ThresholdSetting({ studioId, threshold, onOpenChange }: { studioId: string; threshold: number; onOpenChange?: (open: boolean) => void }) {
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = threshold >= 1; // never show 0: a threshold below 1 means none is set

  function change(next: boolean) {
    if (saving) return;
    setOpen(next);
    onOpenChange?.(next);
    if (next) { setValue(String(set ? threshold : 1)); setError(''); }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const v = value.trim();
    if (!/^\d{1,6}$/.test(v) || Number(v) < 1) { setError(MESSAGE); return; }
    setError('');
    setSaving(true);
    const r = await saveThreshold(studioId, Number(v)).catch(() => ({ ok: false as const, error: 'Couldn’t save. Try again.' }));
    setSaving(false);
    if (!r.ok) { setError(r.error); return; }
    toast('Saved');
    setOpen(false);
    onOpenChange?.(false);
    router.refresh();
  }

  return (
    <div className="mt-2 text-[13px] leading-[18px] text-site-ink/60">
      {set ? `${threshold} or more visits this plan period` : 'Not set yet'}
      {' · '}
      <Popover.Root open={open} onOpenChange={change}>
        <Popover.Trigger asChild>
          <button type="button" aria-label="Edit how many visits make a customer regular" className="rounded text-site-ink/60 underline underline-offset-4 outline-none hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30">
            Edit
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="start" sideOffset={8} collisionPadding={12} className="z-[140] w-[min(320px,calc(100vw-24px))] rounded-[16px] border border-site-ink/[0.07] bg-white p-4 shadow-card-hover outline-none">
            <form onSubmit={save} noValidate>
              <Label htmlFor={`${id}-n`} className="text-[14px]">Count a customer as regular from</Label>
              <div className="flex items-center gap-2.5">
                <Input
                  id={`${id}-n`} type="number" min={1} step={1} inputMode="numeric" fieldSize="dense" className="w-24 text-[15px]"
                  value={value} invalid={!!error} aria-describedby={error ? `${id}-e` : undefined}
                  onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.currentTarget.select()}
                />
                <span className="text-[15px] text-site-ink2">visits</span>
              </div>
              {error && <p id={`${id}-e`} role="alert" className="mt-2 text-[14px] leading-5 text-red-600">{error}</p>}
              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => change(false)}>Cancel</Button>
                <Button type="submit" loading={saving}>Save</Button>
              </div>
            </form>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
