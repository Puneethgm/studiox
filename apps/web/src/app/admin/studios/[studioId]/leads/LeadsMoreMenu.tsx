'use client';

import { useState } from 'react';
import { Download, MoreHorizontal, Sparkles, Upload } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import type { Campaign } from '@/lib/types';
import { ImportLeadsDialog } from './ImportLeadsDialog';
import { TurnOnAiByStatusDialog } from './TurnOnAiByStatusDialog';

/**
 * The top bar's ⋯ menu: Import leads, Export CSV, Turn on AI by status.
 *
 * The two dialogs are siblings of the menu, opened from state, so they outlive the menu closing (a menu that unmounts its
 * children on close would otherwise unmount whatever dialog was opened from inside it before the click ever landed).
 */
export function LeadsMoreMenu({ studioId, campaigns, canExport, onExport }: { studioId: string; campaigns: Campaign[]; canExport: boolean; onExport: () => void }) {
  const [dialog, setDialog] = useState<'import' | 'ai' | null>(null);
  // The menu hands focus back to its button as it closes. Opening a tick later lets that happen first, so the dialog's own
  // focus (it moves in on open) is the one that sticks.
  const open = (d: 'import' | 'ai') => () => { setTimeout(() => setDialog(d), 60); };

  const items: MenuItem[] = [
    { key: 'import', label: 'Import leads', icon: <Upload />, onSelect: open('import') },
    { key: 'export', label: 'Export CSV', icon: <Download />, onSelect: onExport, disabled: !canExport },
    { key: 'ai', label: 'Turn on AI by status', icon: <Sparkles />, onSelect: open('ai') },
  ];

  return (
    <>
      <Menu
        label="More actions" items={items}
        trigger={<IconButton size="md" label="More actions" className="border border-[var(--border-default)] bg-white hover:bg-site-paper [&>svg]:h-[18px] [&>svg]:w-[18px]"><MoreHorizontal /></IconButton>}
      />
      <ImportLeadsDialog open={dialog === 'import'} onClose={() => setDialog(null)} studioId={studioId} campaigns={campaigns} />
      <TurnOnAiByStatusDialog open={dialog === 'ai'} onClose={() => setDialog(null)} studioId={studioId} />
    </>
  );
}
