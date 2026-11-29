'use client';

// Edit one pending birthday message: the text (with the same placeholder chips and preview as Templates), the picture (an upload,
// not a web address), then "Save" or "Save and approve". Mounted only while it is open (key = the message), so each opening starts
// from the message as it is. Esc, the backdrop and ✕ ask "Discard changes?" first when something was changed.

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { MessageImageField } from '@/components/messages/MessageImageField';
import { MessagePreview } from '@/components/messages/MessagePreview';
import { TokenChips, useTokenInsert } from '@/components/messages/TokenChips';
import { BIRTHDAY_TOKENS, T_FIRST_NAME, samplesFor } from '@/components/messages/tokens';
import { dateLabel, displayName, firstNameOf, type BirthdayApproval } from './logic';
import type { Draft } from './useApprovals';

export function EditApprovalSheet({ studioId, businessName, row, today, onClose, onSave }: {
  studioId: string;
  businessName: string;
  row: BirthdayApproval;
  today: string;
  onClose: () => void;
  /** Resolves with an error to show here, or null when it worked (the caller then closes the sheet). */
  onSave: (row: BirthdayApproval, draft: Draft, andApprove: boolean) => Promise<string | null>;
}) {
  const start = useRef({ text: row.messageBody ?? '', image: row.imageUrl ?? '' }).current;
  const [text, setText] = useState(start.text);
  const [image, setImage] = useState(start.image);
  const [uploading, setUploading] = useState(false);
  const [working, setWorking] = useState<'save' | 'approve' | null>(null);
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const insert = useTokenInsert(area, text, (v) => { setText(v); setFieldError(''); });
  const dirty = text !== start.text || image !== start.image;
  const name = displayName(row.leadName);
  // The preview fills the placeholders for this customer, as they will read.
  const samples = { ...samplesFor(BIRTHDAY_TOKENS, businessName), [T_FIRST_NAME.token]: firstNameOf(row.leadName) || T_FIRST_NAME.sample };

  async function requestClose() {
    if (working) return;
    if (dirty && !(await confirmDialog({ title: 'Discard changes?', message: 'Your changes to this message won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }

  async function submit(andApprove: boolean) {
    if (!text.trim()) { setFieldError('Write a message first.'); area.current?.focus(); return; }
    setError('');
    setWorking(andApprove ? 'approve' : 'save');
    try {
      const err = await onSave(row, { messageBody: text, imageUrl: image }, andApprove);
      if (err) setError(err); else onClose();
    } catch {
      setError('Couldn’t reach the server. Try again.');
    } finally {
      setWorking(null);
    }
  }

  return (
    <Sheet
      open
      onClose={() => void requestClose()}
      title="Edit birthday message"
      footer={(
        <>
          <Button variant="secondary" size="lg" disabled={!dirty || uploading || !!working} loading={working === 'save'} onClick={() => void submit(false)}>Save</Button>
          <Button size="lg" disabled={uploading || !!working} loading={working === 'approve'} onClick={() => void submit(true)}>Save and approve</Button>
        </>
      )}
    >
      <div className="space-y-5">
        <p className="break-words text-[14px] leading-5 text-site-ink/70">For {name} · {dateLabel(row.scheduledDate, today)}</p>
        <div className="space-y-2">
          <Field label="Message" error={fieldError}>
            {(id, d) => (
              <Textarea ref={area} id={id} aria-describedby={d} rows={6} className="text-[15px]" value={text} invalid={!!fieldError} onChange={(e) => { setText(e.target.value); setFieldError(''); }} />
            )}
          </Field>
          <TokenChips tokens={BIRTHDAY_TOKENS} onInsert={insert} disabled={!!working} />
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-site-ink2">Preview</p>
          <MessagePreview text={text} samples={samples} imageUrl={image || undefined} businessName={businessName} />
        </div>
        <MessageImageField businessId={studioId} url={image} onChange={setImage} onBusy={setUploading} />
        {error && <p role="alert" className="text-[14px] font-medium text-red-600">{error}</p>}
      </div>
    </Sheet>
  );
}
