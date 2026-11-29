'use client';

// The saved quick replies: the list, saving and deleting. The composer offers the same list.

import { useCallback, useState } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { Attachment } from '@/lib/types';
import type { LoadState, Template } from './model';
import { errorText } from './toolLogic';

export interface ReplyContent { name: string; body: string; channelKinds: string[]; attachments: Attachment[] }

export function useQuickReplies({ studioId }: { studioId: string }) {
  const base = `/api/v1/studios/${studioId}/messaging/templates`;
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesState, setTemplatesState] = useState<LoadState>('loading');

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await api<{ templates?: Template[] }>(base, { cache: 'no-store' });
      setTemplates(res.templates ?? []);
      setTemplatesState('ready');
    } catch {
      setTemplatesState((s) => (s === 'ready' ? s : 'error'));
    }
  }, [base]);
  const reloadTemplates = useCallback(() => { setTemplatesState((s) => (s === 'error' ? 'loading' : s)); void fetchTemplates(); }, [fetchTemplates]);

  /** Throws on failure, so the sheet can say why and keep what was typed. */
  async function saveTemplate(id: string | null, content: ReplyContent) {
    await api(id ? `${base}/${id}` : base, { method: id ? 'PUT' : 'POST', json: content });
    toast('Quick reply saved');
    void fetchTemplates();
  }

  async function deleteTemplate(t: Template) {
    if (!(await confirmDialog({ title: 'Delete this quick reply?', message: `“${t.name}” will be gone from the composer too.`, confirmLabel: 'Delete', plain: true, destructive: true }))) return;
    try {
      await api(`${base}/${t.id}`, { method: 'DELETE' });
      toast('Quick reply deleted');
    } catch (e) {
      toast(errorText(e, 'Couldn’t delete the quick reply. Try again.'), 'error');
    }
    void fetchTemplates();
  }

  return { templates, templatesState, fetchTemplates, reloadTemplates, saveTemplate, deleteTemplate };
}
