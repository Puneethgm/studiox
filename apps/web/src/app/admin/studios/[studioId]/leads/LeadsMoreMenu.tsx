'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, Download } from 'lucide-react';
import type { Campaign } from '@/lib/types';
import { EnableAIButton } from './EnableAIButton';
import { ImportLeadsButton } from './ImportLeadsButton';

// Shared by every row in the menu (including the two Button-based triggers,
// via their triggerClassName override) so the icon/text baseline, height
// and padding line up exactly with the plain Export link below them.
const MENU_ROW_CLASS =
  'flex h-9 w-full items-center justify-start gap-2 rounded-xl px-3 text-xs font-bold text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/5';

// Groups the secondary Leads-page actions (Enable AI, Import, Export) behind
// one "More" trigger so the header row only has to show Add Lead as its
// main, always-visible action.
export function LeadsMoreMenu({
  studioId,
  campaigns,
  exportHref,
}: {
  studioId: string;
  campaigns: Campaign[];
  exportHref: string;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setPos({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
    }
    function onClick(e: MouseEvent) {
      if (triggerRef.current && !triggerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-zinc-700 hover:bg-white/20 dark:text-zinc-200 dark:hover:bg-neutral-800/50 shadow-sm shrink-0"
        title="More actions"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {mounted && open && pos && createPortal(
        <div
          className="fixed z-50 flex w-56 flex-col gap-1.5 rounded-2xl border border-zinc-200 bg-white p-2 shadow-2xl dark:border-zinc-800 dark:bg-neutral-900"
          style={{ top: pos.top, right: pos.right }}
        >
          <EnableAIButton studioId={studioId} triggerClassName={MENU_ROW_CLASS} />
          <ImportLeadsButton studioId={studioId} campaigns={campaigns} triggerClassName={MENU_ROW_CLASS} />
          <a
            href={exportHref}
            className={MENU_ROW_CLASS}
            onClick={() => setOpen(false)}
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </a>
        </div>,
        document.body,
      )}
    </>
  );
}
