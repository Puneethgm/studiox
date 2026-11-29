'use client';

import { AlertCircle, Check, Loader2 } from 'lucide-react';
import type { SaveStatus } from './useAutosave';

/** The one save indicator, in a card header: Saving…, Saved, or Couldn't save · Retry. Nothing shows while idle. */
export function SaveState({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-site-ink/60">
      {status === 'saving' && <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Saving…</>}
      {status === 'saved' && <><Check className="h-3.5 w-3.5" aria-hidden="true" />Saved</>}
      {status === 'error' && (
        <span className="inline-flex items-center gap-1.5 text-red-600">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          Couldn’t save ·
          <button type="button" onClick={onRetry} className="rounded font-medium underline underline-offset-2 outline-none hover:text-red-700 focus-visible:ring-2 focus-visible:ring-red-600/30">Retry</button>
        </span>
      )}
    </span>
  );
}
