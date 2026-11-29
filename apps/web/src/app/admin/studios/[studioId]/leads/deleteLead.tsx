import { Trash2 } from 'lucide-react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/toast';
import { deleteLeadAction } from './actions';

/**
 * Ask, then delete one lead. Resolves true when it is gone (the caller refreshes), false when cancelled or refused: a
 * refusal (a lead with payment history is turned away server-side) is shown as an error toast with the server's words.
 * The confirmation mounts its own root, so it works from a ⋯ menu row, a table cell inside a link or a draggable card alike.
 */
export async function deleteLeadWithConfirm(studioId: string, leadId: string, leadName: string): Promise<boolean> {
  const ok = await confirmDialog({
    title: 'Delete lead?',
    message: <>Permanently delete {leadName ? <strong className="font-medium text-site-ink2">{leadName}</strong> : 'this lead'}? This can’t be undone. Their conversation history is kept, but the lead record itself is gone.</>,
    confirmLabel: 'Delete', destructive: true, tone: 'danger', icon: Trash2,
  });
  if (!ok) return false;
  try {
    const res = await deleteLeadAction(studioId, leadId);
    if (res.ok) { toast('Lead deleted'); return true; }
    toast(res.error || 'Couldn’t delete the lead.', 'error');
  } catch {
    toast('Couldn’t delete the lead. Try again.', 'error');
  }
  return false;
}
