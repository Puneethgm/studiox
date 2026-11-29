'use client';

// The pieces the message editors share: the draft of one message (default text or the user's own), the message field with its
// token chips and live preview, and the Save / Discard row.

import { Pencil } from 'lucide-react';
import { useRef, useState } from 'react';
import { MessagePreview } from '@/components/messages/MessagePreview';
import { TokenChips, useTokenInsert } from '@/components/messages/TokenChips';
import type { MessageToken } from '@/components/messages/tokens';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import { cn } from '@/lib/cn';
import { normalizeMessage } from './logic';

/**
 * The draft of one message. `saved` is what the API stores: '' means "use the default text". While not editing, the default shows
 * (grey, read-only); Edit copies it into the textarea. `value` is what Save would store, so the default text itself, or an empty
 * box, is still '' and is never saved as if it were custom.
 */
export function useMessageDraft(saved: string, defaultText: string) {
  const [editing, setEditing] = useState(saved !== '');
  const [text, setText] = useState(saved);
  const value = editing ? normalizeMessage(text, defaultText) : '';
  return {
    editing, text, setText, value,
    dirty: value !== saved,
    edit: () => { setText(defaultText); setEditing(true); },
    showDefault: () => { setText(''); setEditing(false); },
    discard: () => { setText(saved); setEditing(saved !== ''); },
  };
}
export type MessageDraft = ReturnType<typeof useMessageDraft>;

const LABEL = 'text-[14px] font-medium text-[var(--text-primary)]';

/**
 * Label with Edit / Reset to default, the textarea (the default text in grey while not editing), the token chips and the preview.
 * `onUseDefault` is the editor's "Reset to default" (it asks and saves when a custom message is stored).
 */
export function MessageField({ id, draft, defaultText, tokens, samples, businessName, imageUrl, error, onUseDefault }: {
  id: string; draft: MessageDraft; defaultText: string; tokens: MessageToken[]; samples: Record<string, string>;
  businessName: string; imageUrl?: string; error?: string; onUseDefault: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = useTokenInsert(ref, draft.text, draft.setText);
  const shown = draft.editing ? draft.text : defaultText;
  const described = error ? `${id}-error` : `${id}-hint`;
  return (
    <div>
      <div className="mb-1.5 flex min-h-8 items-center justify-between gap-3">
        <label htmlFor={id} className={LABEL}>Message</label>
        {draft.editing ? (
          <Button variant="ghost" size="sm" onClick={onUseDefault}>Reset to default</Button>
        ) : (
          <Button
            variant="secondary" size="sm" leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
            onClick={() => { draft.edit(); requestAnimationFrame(() => { const el = ref.current; el?.focus(); el?.setSelectionRange(defaultText.length, defaultText.length); }); }}
          >
            Edit
          </Button>
        )}
      </div>
      <Textarea
        id={id} ref={ref} rows={6} value={shown} readOnly={!draft.editing} invalid={!!error} aria-describedby={described}
        onChange={(e) => draft.setText(e.target.value)}
        className={cn(!draft.editing && 'cursor-default bg-site-ink/[.03] text-site-ink/60 hover:border-[var(--border-default)] focus-visible:ring-0')}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">{error}</p>
      ) : (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
          {draft.editing ? 'Insert a placeholder at the cursor. Use *bold* and _italic_ for emphasis.' : 'You’re using the default text. Choose Edit to write your own.'}
        </p>
      )}
      <TokenChips tokens={tokens} onInsert={insert} disabled={!draft.editing} className="mt-3" />
      <div className="mt-5">
        <p className={cn(LABEL, 'mb-1.5')}>Preview</p>
        <MessagePreview text={shown} samples={samples} imageUrl={imageUrl} businessName={businessName} />
      </div>
    </div>
  );
}

/** Save (primary) and, once something changed, Discard beside it; a failed save's message stays on the left. */
export function EditorFooter({ dirty, saving, error, disabled, onDiscard }: { dirty: boolean; saving: boolean; error: string | null; disabled?: boolean; onDiscard: () => void }) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
      {error && <p role="alert" className="mr-auto text-[13px] font-medium text-red-600">{error}</p>}
      {dirty && <Button variant="ghost" onClick={onDiscard} disabled={saving}>Discard</Button>}
      <Button type="submit" loading={saving} disabled={!dirty || disabled}>Save</Button>
    </div>
  );
}
