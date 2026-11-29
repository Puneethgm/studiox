'use client';

import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { Campaign } from '@/lib/types';
import { AddLeadSheet } from './AddLeadSheet';

// The "Add lead" button and the sheet it opens (AddLeadSheet), for the Leads page. The Pipeline opens the same sheet from its own state.

export function AddLeadButton({ studioId, campaigns, variant = 'outline', size = 'sm', compact }: {
  studioId: string; campaigns: Campaign[];
  variant?: 'outline' | 'primary'; size?: 'sm' | 'md';
  /** Icon only below 640px (the top bar is crowded there). */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={variant} size={size} onClick={() => setOpen(true)} aria-label="Add lead"
        leftIcon={<UserPlus className={size === 'md' ? 'h-[18px] w-[18px]' : 'h-3.5 w-3.5'} />}
        className={compact ? 'shrink-0 px-2.5 max-sm:gap-0 sm:px-4' : 'shrink-0'}
      >
        {compact ? <span className="hidden sm:inline">Add lead</span> : 'Add lead'}
      </Button>
      <AddLeadSheet open={open} onClose={() => setOpen(false)} studioId={studioId} campaigns={campaigns} />
    </>
  );
}
