'use client';

import { AlertCircle, Loader2 } from 'lucide-react';
import { fmtDate } from '@/app/admin/leads/data';
import { Card } from '@/components/ui/Card';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';

/** `unknown`: the status could not be read yet, so the strip says nothing about it rather than "Up to date". */
export type SyncState = 'updating' | 'ok' | 'error' | 'unknown';

/**
 * One line at the top of the page: whether the assistant replies at all, how many documents it has, when it last learned
 * something new, and (live) whether that is still being processed. This replaces the old "Embedding complete" pop-up.
 * No plan limit is shown: the API has no knowledge-base limit field to read.
 */
export function StatusStrip({ aiOn, documents, updatedAt, sync, onRetry }: { aiOn: boolean; documents: number; updatedAt: string | null; sync: SyncState; onRetry: () => void }) {
  return (
    <Card noPadding>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 text-[15px] text-site-ink2">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-full', aiOn ? 'bg-site-green' : 'bg-site-ink/30')} />
          {aiOn ? (
            <>AI replies: <span className="font-medium">On</span></>
          ) : (
            <Tooltip label="AI replies are switched off for this business. Contact support to turn them on.">
              <span>AI replies: <span className="font-medium">Off</span></span>
            </Tooltip>
          )}
        </span>
        <span className="tabular-nums">{documents.toLocaleString('en-US')} {documents === 1 ? 'document' : 'documents'}</span>
        <span className="text-site-ink/70">Last updated <span suppressHydrationWarning>{updatedAt ? fmtDate(updatedAt) : '—'}</span></span>
        <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
          {sync === 'updating' && <><Loader2 className="h-4 w-4 animate-spin text-site-ink/60" aria-hidden="true" />Updating…</>}
          {sync === 'ok' && <span className="text-site-ink/70">Up to date</span>}
          {sync === 'error' && (
            <>
              <AlertCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
              <span className="text-red-600">Couldn’t update. Try saving again.</span>
              <button type="button" onClick={onRetry} className="rounded font-medium text-site-ink2 underline underline-offset-2 outline-none hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30">Retry</button>
            </>
          )}
        </span>
      </div>
    </Card>
  );
}
