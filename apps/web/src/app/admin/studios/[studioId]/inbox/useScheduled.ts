'use client';

// Scheduled messages: the queue and what can be done to it. The sheet's own form lives in ScheduleSheet.tsx.

import { useCallback, useState } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { Attachment, ChannelKind, Conversation } from '@/lib/types';
import type { LoadState, PendingJob } from './model';
import { errorText, type Recipient } from './toolLogic';

export interface JobContent { body: string; scheduledFor: string; attachments: Attachment[] }

export function useScheduled({ studioId, refreshConversations }: { studioId: string; refreshConversations: () => Promise<void> }) {
  const base = `/api/v1/studios/${studioId}/messaging`;
  const [jobs, setJobs] = useState<PendingJob[]>([]);
  const [jobsState, setJobsState] = useState<LoadState>('loading');
  const [retrying, setRetrying] = useState(false);

  /** A failed re-read keeps what is on screen; only a first load can end in the error state. */
  const fetchJobs = useCallback(async () => {
    try {
      const res = await api<{ jobs?: PendingJob[] }>(`${base}/jobs`, { cache: 'no-store' });
      setJobs(res.jobs ?? []);
      setJobsState('ready');
    } catch {
      setJobsState((s) => (s === 'ready' ? s : 'error'));
    }
  }, [base]);
  const reloadJobs = useCallback(() => { setJobsState((s) => (s === 'error' ? 'loading' : s)); void fetchJobs(); }, [fetchJobs]);

  async function sendJobNow(job: PendingJob) {
    try {
      await api(`${base}/jobs/${job.id}/trigger`, { method: 'POST' });
      toast('Sending now');
    } catch (e) {
      toast(errorText(e, 'Couldn’t send it. Try again.'), 'error');
    }
    setTimeout(() => void fetchJobs(), 300);
  }

  async function retryBlocked() {
    setRetrying(true);
    try {
      const res = await api<{ retried: number }>(`${base}/jobs/retry-blocked`, { method: 'POST' });
      toast(`Retried ${res.retried} blocked message${res.retried === 1 ? '' : 's'}. Any still over the WhatsApp daily limit will go blocked again until it resets.`);
      setTimeout(() => void fetchJobs(), 300);
    } catch (e) {
      toast(errorText(e, 'Failed to retry blocked messages.'), 'error');
    } finally {
      setRetrying(false);
    }
  }

  async function cancelJob(job: PendingJob) {
    if (!(await confirmDialog({ title: 'Cancel this message?', message: 'It won’t be sent.', confirmLabel: 'Cancel message', cancelLabel: 'Keep it', plain: true, destructive: true }))) return;
    try {
      await api(`${base}/jobs/${job.id}`, { method: 'DELETE' });
      toast('Message cancelled');
    } catch (e) {
      toast(errorText(e, 'Couldn’t cancel the message. Try again.'), 'error');
    }
    void fetchJobs();
  }

  /** Throws on failure, so the sheet can say why and keep what was typed. */
  async function updateJob(id: number, content: JobContent) {
    await api(`${base}/jobs/${id}`, { method: 'PUT', json: content });
    void fetchJobs();
  }

  /** One message per person, in turn. Everyone is tried; the ones that failed come back with the reason. */
  async function scheduleJobs(channelKind: ChannelKind, recipients: Recipient[], content: JobContent) {
    const failed: { recipient: Recipient; reason: string }[] = [];
    let startedChats = false;
    for (const r of recipients) {
      let conversationId = r.conversationId;
      try {
        // A lead with no chat on this channel: start one with their number, then schedule against it like any other.
        if (!conversationId) {
          conversationId = (await api<Conversation>(`${base}/conversations`, { method: 'POST', json: { channelKind, contactValue: r.phone } })).id;
          startedChats = true;
        }
        await api(`${base}/jobs`, { method: 'POST', json: { conversationId, ...content } });
      } catch (e) {
        // Keep a chat that was started, so a second try doesn't start it again.
        failed.push({ recipient: conversationId ? { ...r, conversationId, phone: undefined } : r, reason: errorText(e, 'Couldn’t schedule it.') });
      }
    }
    if (startedChats) void refreshConversations();
    if (failed.length < recipients.length) void fetchJobs();
    return failed;
  }

  return { jobs, jobsState, retrying, fetchJobs, reloadJobs, sendJobNow, retryBlocked, cancelJob, updateJob, scheduleJobs };
}
