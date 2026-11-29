'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MoreHorizontal } from 'lucide-react';
import { api } from '@/lib/api';
import { IconButton } from '@/components/ui/IconButton';
import { toast } from '@/components/ui/toast';

/** The "⋯" menu on a business row: open it, close/reopen it, pause/turn on AI replies. */
export function BusinessRowMenu({ id, name, active, aiOn, managed }: { id: string; name: string; active: boolean; aiOn: boolean; managed: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  async function update(path: string, json: object, done: string) {
    setBusy(true);
    try {
      await api(path, { method: 'PATCH', json });
      toast(done, 'success');
      router.refresh();
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : `Couldn't update ${name}. Try again.`, 'error');
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }

  const item = 'flex h-9 w-full items-center rounded-[10px] px-3 text-left text-[14px] text-site-ink transition-colors hover:bg-site-paper disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-white/5';
  return (
    // Above the row's stretched link; the open menu also has to sit above the rows below it.
    <div ref={ref} className={open ? 'relative z-30' : 'relative z-10'}>
      <IconButton
        onClick={() => setOpen((v) => !v)}
        label={`Actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreHorizontal />
      </IconButton>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-52 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-1 shadow-card-hover">
          {managed && <Link role="menuitem" href={`/admin/studios/${id}`} className={item}>Open dashboard</Link>}
          {managed && <Link role="menuitem" href={`/admin/studios/${id}/settings`} className={item}>Business settings</Link>}
          <button role="menuitem" type="button" disabled={busy} className={item}
            onClick={() => update(`/api/v1/admin/studios/${id}`, { active: !active }, `${name} is now ${active ? 'closed' : 'open'}.`)}>
            {active ? 'Close business' : 'Reopen business'}
          </button>
          <button role="menuitem" type="button" disabled={busy} className={item}
            onClick={() => update(`/api/v1/admin/studios/${id}/ai-access`, { enabled: !aiOn }, `AI replies ${aiOn ? 'paused' : 'turned on'} for ${name}.`)}>
            {aiOn ? 'Pause AI replies' : 'Turn on AI replies'}
          </button>
        </div>
      )}
    </div>
  );
}
