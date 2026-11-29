'use client';

// "Import leads" on Birthdays: the Leads page's own import dialog, opened from this page's state (the top-bar pill and the empty
// calendar both open it). The campaigns are read only now, when it opens, not on every visit to the page. If that read is refused
// (staff without the Campaigns permission) the dialog says so and imports without a campaign; any other failure is a toast.

import { useState } from 'react';
import { toast } from '@/components/ui/toast';
import type { Campaign } from '@/lib/types';
import { ImportLeadsDialog } from '../leads/ImportLeadsDialog';
import { loadImportCampaigns } from './actions';

const HINT = 'Add birthdays by importing a CSV with a Date of birth column.';

export function useImportLeads(studioId: string) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [forbidden, setForbidden] = useState(false);

  async function openDialog() {
    if (loading) return;
    setLoading(true);
    try {
      const r = await loadImportCampaigns(studioId);
      if (!r.ok) { toast(`${r.error} Try again.`, 'error'); return; }
      setCampaigns(r.campaigns);
      setForbidden(r.forbidden);
      setOpen(true);
    } catch {
      toast('Couldn’t load your campaigns. Try again.', 'error');
    } finally {
      setLoading(false);
    }
  }

  const dialog = <ImportLeadsDialog open={open} onClose={() => setOpen(false)} studioId={studioId} campaigns={campaigns} hint={HINT} campaignsForbidden={forbidden} />;
  return { openDialog, loading, dialog };
}
