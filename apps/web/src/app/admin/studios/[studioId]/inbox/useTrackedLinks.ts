'use client';

// The tracked ("trigger") links: the list, saving and deleting. The composer and the schedule sheet offer the same list.

import { useCallback, useState } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { LoadState, TriggerLink } from './model';
import { errorText } from './toolLogic';

export function useTrackedLinks({ studioId }: { studioId: string }) {
  const base = `/api/v1/studios/${studioId}/messaging/trigger-links`;
  const [triggerLinks, setTriggerLinks] = useState<TriggerLink[]>([]);
  const [linksState, setLinksState] = useState<LoadState>('loading');

  const fetchTriggerLinks = useCallback(async () => {
    try {
      const res = await api<{ triggerLinks?: TriggerLink[] }>(base, { cache: 'no-store' });
      setTriggerLinks(res.triggerLinks ?? []);
      setLinksState('ready');
    } catch {
      setLinksState((s) => (s === 'ready' ? s : 'error'));
    }
  }, [base]);
  const reloadTriggerLinks = useCallback(() => { setLinksState((s) => (s === 'error' ? 'loading' : s)); void fetchTriggerLinks(); }, [fetchTriggerLinks]);

  /** Throws on failure, so the sheet can say why and keep what was typed. */
  async function saveLink(id: string | null, content: { name: string; url: string }) {
    await api(id ? `${base}/${id}` : base, { method: id ? 'PUT' : 'POST', json: content });
    toast('Link saved');
    void fetchTriggerLinks();
  }

  async function deleteLink(link: TriggerLink) {
    if (!(await confirmDialog({ title: 'Delete this tracked link?', message: `“${link.name}” and its click count will be removed. This can’t be undone.`, confirmLabel: 'Delete', plain: true, destructive: true }))) return;
    try {
      await api(`${base}/${link.id}`, { method: 'DELETE' });
      toast('Link deleted');
    } catch (e) {
      toast(errorText(e, 'Couldn’t delete the link. Try again.'), 'error');
    }
    void fetchTriggerLinks();
  }

  return { triggerLinks, linksState, fetchTriggerLinks, reloadTriggerLinks, saveLink, deleteLink };
}
