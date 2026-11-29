'use client';

// The two payment confirmation messages (one-off and subscription). They are fields of the business, saved one at a time through the
// business settings Server Action: saving this message sends this field only, never the other message's text.

import { useEffect, useId } from 'react';
import { PAYMENT_TOKENS, samplesFor } from '@/components/messages/tokens';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { updateStudioSettings } from '../settings/actions';
import { AMOUNT_TOKEN, DEFAULT_ONE_OFF, DEFAULT_SUBSCRIPTION, amountSample } from './logic';
import { EditorFooter, MessageField, useMessageDraft } from './parts';
import { useSave } from './save';

const KINDS = {
  'one-off': {
    field: 'trialConfirmationMessage', title: 'Payment confirmation (one-off)', defaultText: DEFAULT_ONE_OFF, done: 'One-off payment confirmation saved',
    help: 'Sent right after a customer pays a one-off amount, e.g. a first visit or a deposit.',
  },
  subscription: {
    field: 'membershipConfirmationMessage', title: 'Payment confirmation (subscription)', defaultText: DEFAULT_SUBSCRIPTION, done: 'Subscription payment confirmation saved',
    help: 'Sent after a customer starts a repeating plan.',
  },
} as const;

export function PaymentEditor({ kind, studioId, studioSlug, businessName, currency, saved, onSaved, onDirty }: {
  kind: keyof typeof KINDS; studioId: string; studioSlug: string; businessName: string; currency?: string;
  /** The stored message ('' = the default text). */
  saved: string; onSaved: (value: string) => void; onDirty: (dirty: boolean) => void;
}) {
  const k = KINDS[kind];
  const id = useId();
  const draft = useMessageDraft(saved, k.defaultText);
  const save = useSave();
  useEffect(() => { onDirty(draft.dirty); return () => onDirty(false); }, [draft.dirty, onDirty]);

  const store = (value: string, done: string) => save.run(() => updateStudioSettings(studioId, studioSlug, { [k.field]: value }), done);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.dirty || save.saving) return;
    const value = draft.value; // '' when the text is the default or empty: the default is never saved as custom
    if (await store(value, k.done)) {
      onSaved(value);
      if (value === '') draft.showDefault();
    }
  }

  async function resetToDefault() {
    if (saved === '') return draft.showDefault(); // only a copy of the default was being edited: nothing stored to remove
    const ok = await confirmDialog({ title: 'Reset to the default text?', message: 'Your own message is removed and the default text is sent instead.', confirmLabel: 'Reset', cancelLabel: 'Keep my message' });
    if (ok && (await store('', 'Using the default text'))) { onSaved(''); draft.showDefault(); }
  }

  return (
    <Card title={k.title} subtitle={k.help} serifTitle>
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.saving} className="m-0 min-w-0 border-0 p-0">
          <MessageField
            id={`${id}-message`} draft={draft} defaultText={k.defaultText} tokens={PAYMENT_TOKENS} businessName={businessName}
            samples={{ ...samplesFor(PAYMENT_TOKENS, businessName), [AMOUNT_TOKEN]: amountSample(currency) }}
            error={save.fieldErrors[k.field]} onUseDefault={() => void resetToDefault()}
          />
        </fieldset>
        <EditorFooter dirty={draft.dirty} saving={save.saving} error={save.error} onDiscard={() => { draft.discard(); save.clear(); }} />
      </form>
    </Card>
  );
}
