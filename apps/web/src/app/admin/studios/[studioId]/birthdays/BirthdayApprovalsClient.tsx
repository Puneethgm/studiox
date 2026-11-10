'use client';

import { useState } from 'react';
import { Check, X, Pencil, ImageIcon } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { formatDate } from '@/lib/datetime';
import { updateBirthdayApproval, type BirthdayApproval, type BirthdayApprovalStatus } from './actions';

const STATUS_TONE: Record<BirthdayApprovalStatus, BadgeTone> = {
  pending: 'warning',
  approved: 'info',
  sent: 'success',
  rejected: 'danger',
  expired: 'neutral',
};

export function BirthdayApprovalsClient({
  studioId,
  initialApprovals,
}: {
  studioId: string;
  initialApprovals: BirthdayApproval[];
}) {
  const [approvals, setApprovals] = useState(initialApprovals);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [draftImageUrl, setDraftImageUrl] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function startEdit(a: BirthdayApproval) {
    setEditingId(a.id);
    setDraftBody(a.messageBody);
    setDraftImageUrl(a.imageUrl ?? '');
    setError(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setError(null);
  }

  async function saveEdit(id: string) {
    setBusyId(id);
    setError(null);
    const result = await updateBirthdayApproval(studioId, id, {
      messageBody: draftBody,
      imageUrl: draftImageUrl,
    });
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setApprovals((prev) => prev.map((a) => (a.id === id ? result.approval : a)));
    setEditingId(null);
  }

  async function decide(a: BirthdayApproval, status: 'approved' | 'rejected') {
    setBusyId(a.id);
    setError(null);
    // If mid-edit on this row, send the edited text along with the decision
    // in one call rather than making the owner save twice.
    const payload =
      editingId === a.id
        ? { messageBody: draftBody, imageUrl: draftImageUrl, status }
        : { status };
    const result = await updateBirthdayApproval(studioId, a.id, payload);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setApprovals((prev) => prev.map((x) => (x.id === a.id ? result.approval : x)));
    if (editingId === a.id) setEditingId(null);
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
          {error}
        </div>
      )}
      <div className="overflow-x-auto">
        <div className="min-w-[640px] space-y-3">
          {approvals.map((a) => {
            const isEditing = editingId === a.id;
            const isBusy = busyId === a.id;
            const canDecide = a.status === 'pending';
            return (
              <div
                key={a.id}
                className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-900 dark:text-white">
                        {a.leadName || 'Unnamed lead'}
                      </span>
                      <Badge tone={STATUS_TONE[a.status]}>{a.status}</Badge>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-400">
                      {a.leadPhone ? `${a.leadPhone} · ` : ''}
                      Scheduled {formatDate(a.scheduledDate)}
                    </div>
                  </div>

                  {canDecide && !isEditing && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => startEdit(a)}
                        leftIcon={<Pencil className="h-3.5 w-3.5" />}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => decide(a, 'rejected')}
                        leftIcon={<X className="h-3.5 w-3.5" />}
                      >
                        Reject
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={isBusy}
                        onClick={() => decide(a, 'approved')}
                        leftIcon={<Check className="h-3.5 w-3.5" />}
                      >
                        Approve
                      </Button>
                    </div>
                  )}
                </div>

                <div className="mt-3">
                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                        rows={4}
                        className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2.5 text-sm font-medium text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100 font-mono whitespace-pre-wrap"
                      />
                      <input
                        value={draftImageUrl}
                        onChange={(e) => setDraftImageUrl(e.target.value)}
                        placeholder="Image URL (optional)"
                        className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2 text-xs font-mono text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100"
                      />
                      <div className="flex items-center gap-1.5">
                        <Button variant="secondary" size="sm" onClick={cancelEdit} disabled={isBusy}>
                          Cancel
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => saveEdit(a.id)} loading={isBusy}>
                          Save
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          loading={isBusy}
                          onClick={() => decide(a, 'approved')}
                          leftIcon={<Check className="h-3.5 w-3.5" />}
                        >
                          Save &amp; Approve
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3">
                      <p className="whitespace-pre-wrap text-sm text-zinc-700 dark:text-zinc-300">
                        {a.messageBody}
                      </p>
                      {a.imageUrl && (
                        <a href={a.imageUrl} target="_blank" rel="noreferrer" className="shrink-0">
                          <img
                            src={a.imageUrl}
                            alt="Birthday attachment"
                            className="h-14 w-14 rounded-lg border border-zinc-200 object-cover dark:border-zinc-800"
                          />
                        </a>
                      )}
                      {!a.imageUrl && (
                        <ImageIcon className="h-4 w-4 shrink-0 text-zinc-300 dark:text-zinc-700" />
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
