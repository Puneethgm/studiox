'use client';

// "Instructions and documents": the greeting and the instructions side by side (2/3 + 1/3 from 1024px, stacked below), the Documents
// card full width under them, and the programme start date behind a collapsed "Advanced". Greeting, instructions and the document list
// are saved together by the screen (KnowledgeBase.tsx); each card's header shows the indicator for the field that was last edited.

import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { FieldError, FieldHint } from '@/components/ui/Label';
import { Textarea } from '@/components/ui/Textarea';
import { cn } from '@/lib/cn';
import { updateProgramStartDate } from './actions';
import { DocumentsCard } from './DocumentsCard';
import { friendlyError, type KBFile } from './logic';
import { SaveState } from './SaveState';
import { useAutosave, type SaveStatus } from './useAutosave';

export type Edited = 'greeting' | 'instructions' | 'files';

export function InstructionsTab({
  studioId, businessName, greeting, onGreeting, instructions, onInstructions, files, status, edited, onRetry, stale,
  onAddFiles, onView, onRemove, onTopic, programStartDate,
}: {
  studioId: string; businessName: string;
  greeting: string; onGreeting: (v: string) => void;
  instructions: string; onInstructions: (v: string) => void;
  files: KBFile[];
  /** The save of greeting + instructions + documents, and which of the three was edited last (its card shows the indicator). */
  status: SaveStatus; edited: Edited; onRetry: () => void;
  /** The instructions changed on the server (an answer was added) and could not be reloaded: saving is held back so it isn't overwritten. */
  stale: boolean;
  onAddFiles: () => void; onView: (i: number) => void; onRemove: (i: number) => void; onTopic: (i: number, v: string) => void;
  programStartDate: string;
}) {
  const [date, setDate] = useState(programStartDate);
  const [advanced, setAdvanced] = useState(!!programStartDate);
  const dateSave = useAutosave(date, async (v) => {
    const r = await updateProgramStartDate(studioId, v);
    return r.ok ? null : friendlyError(r.error);
  }, { delay: 800 });
  const shown = (card: Edited): SaveStatus => (edited === card ? status : 'idle');

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-3">
        <Card serifTitle title="Greeting" action={<SaveState status={shown('greeting')} onRetry={onRetry} />}>
          <Textarea
            id="kb-greeting" aria-label="Greeting" rows={7} value={greeting} onChange={(e) => onGreeting(e.target.value)}
            placeholder={`Hi! Thanks for getting in touch with ${businessName}. How can we help?`}
          />
          <FieldHint>
            Sent automatically on the first message of a new conversation. Use <code>{'{{lead_first_name}}'}</code> for the customer’s first name,{' '}
            <code>{'{{lead_name}}'}</code> for their full name and <code>{'{{studio_name}}'}</code> for your business name.
          </FieldHint>
        </Card>

        <Card serifTitle title="Instructions" className="lg:col-span-2" action={<SaveState status={shown('instructions')} onRetry={onRetry} />}>
          <Textarea
            id="kb-instructions" aria-label="Instructions" rows={11} value={instructions} onChange={(e) => onInstructions(e.target.value)}
            placeholder="Paste FAQs, prices, opening hours and policies here…"
          />
          <FieldHint>The assistant reads this to answer customers on every channel. For longer material, add files below.</FieldHint>
          {stale && (
            <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <FieldError message="An answer was just added to your instructions, but we couldn’t load it. Reload the page before editing, so it isn’t overwritten." />
              <Button size="sm" variant="secondary" className="mt-1.5" onClick={() => window.location.reload()}>Reload</Button>
            </div>
          )}
        </Card>
      </div>

      <DocumentsCard files={files} status={shown('files')} onRetry={onRetry} onAdd={onAddFiles} onView={onView} onRemove={onRemove} onTopic={onTopic} />

      <div>
        <button
          type="button" aria-expanded={advanced} aria-controls="kb-advanced" onClick={() => setAdvanced((v) => !v)}
          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[15px] text-site-ink/70 outline-none transition-colors hover:bg-site-ink/[.05] hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30"
        >
          <ChevronRight className={cn('h-4 w-4 transition-transform', advanced && 'rotate-90')} aria-hidden="true" />
          Advanced
        </button>
        {advanced && (
          <div id="kb-advanced" className="mt-3 max-w-[720px]">
            <Card serifTitle title="Programme start date" action={<SaveState status={dateSave.status} onRetry={() => void dateSave.retry()} />}>
              <Field
                label="Week 1, day 1" error={dateSave.status === 'error' ? dateSave.error : undefined}
                hint="If you run a programme in weeks (e.g. a 6-week course), pick the date of week 1, day 1."
              >
                {(id, d) => <Input id={id} aria-describedby={d} type="date" fieldSize="dense" className="max-w-[240px] text-[14px]" value={date} onChange={(e) => setDate(e.target.value)} />}
              </Field>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
