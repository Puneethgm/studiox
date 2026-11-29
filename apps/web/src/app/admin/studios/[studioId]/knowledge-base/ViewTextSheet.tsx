'use client';

// "View text": what the assistant reads from one document. It can be corrected here: every save already sends each document's
// text to the API (the OCR review sends edited text the same way), so an edit is a normal save of the document list.

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { FieldHint, Label } from '@/components/ui/Label';
import { Sheet } from '@/components/ui/Sheet';
import { Textarea } from '@/components/ui/Textarea';
import { toast } from '@/components/ui/toast';
import { wordCount, wordsLabel, type KBFile } from './logic';

export function ViewTextSheet({ file, onClose, onSave }: { file: KBFile | null; onClose: () => void; onSave: (text: string) => void }) {
  const [text, setText] = useState('');
  // Reset only when a different document opens: a background change to the list must not wipe what is being typed.
  const name = file?.name;
  useEffect(() => { setText(file?.text ?? ''); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  const changed = !!file && text !== file.text;

  async function close() {
    if (changed && !(await confirmDialog({ title: 'Discard changes?', message: 'Your edits to this text won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }

  return (
    <Sheet
      open={!!file} onClose={() => void close()} title={file?.name ?? 'Document'}
      footer={<><Button variant="ghost" onClick={() => void close()}>Cancel</Button><Button disabled={!changed} onClick={() => { onSave(text); toast('Text updated'); onClose(); }}>Save changes</Button></>}
    >
      <div>
        <Label htmlFor="kb-doc-text">Text the assistant reads</Label>
        <Textarea id="kb-doc-text" value={text} onChange={(e) => setText(e.target.value)} className="min-h-[55vh] resize-y" placeholder="No text found in this file. Type or paste the text you want the assistant to use." />
        <FieldHint>
          This is what the assistant reads. Edit it if the file was read wrongly. <span className="whitespace-nowrap tabular-nums">{wordsLabel(wordCount(text))}.</span>
        </FieldHint>
      </div>
    </Sheet>
  );
}
