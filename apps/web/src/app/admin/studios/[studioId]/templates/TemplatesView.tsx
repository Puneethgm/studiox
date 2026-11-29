'use client';

// Automatic messages (30): the list of messages on the left (a Select above the editor below 1024px) and one editor on the right.
//
// The selected message lives in the URL (?m=one-off|subscription|birthday|glofox). Each editor holds its own draft and tells this view
// whether it has unsaved changes; switching messages or following a link away then asks "Discard changes?" (useLeaveGuard), and
// reload / close asks through `beforeunload`. This view keeps the last saved copy of every message, so an editor that is shown again
// after a switch starts from what was saved, not from what the page first loaded with.

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';
import type { BirthdayTemplateData } from '../settings/actions';
import { BirthdayEditor } from './BirthdayEditor';
import { GlofoxEditor } from './GlofoxEditor';
import { messageState, parseMessageKey, type GlofoxMapping, type MessageKey } from './logic';
import { PaymentEditor } from './PaymentEditor';
import { confirmDiscard, useLeaveGuard } from './useLeaveGuard';

export interface TemplatesData {
  studioId: string;
  studioSlug: string;
  businessName: string;
  currency?: string;
  /** The business's own time zone (Settings → Availability); '' when none. */
  businessTimezone: string;
  /** The stored payment confirmation messages; '' = use the default text. */
  oneOff: string;
  subscription: string;
  glofox: GlofoxMapping;
  birthday: BirthdayTemplateData;
  /** Show the Glofox row (decided on the server: see the page). */
  glofoxShown: boolean;
}

const NAMES: Record<MessageKey, string> = {
  'one-off': 'Payment confirmation (one-off)',
  subscription: 'Payment confirmation (subscription)',
  birthday: 'Birthday message',
  glofox: 'Glofox plan mapping',
};

export function TemplatesView({ initial }: { initial: TemplatesData }) {
  const { studioId, studioSlug, businessName, currency, businessTimezone, glofoxShown } = initial;
  const [oneOff, setOneOff] = useState(initial.oneOff);
  const [subscription, setSubscription] = useState(initial.subscription);
  const [birthday, setBirthday] = useState(initial.birthday);
  const [glofox, setGlofox] = useState(initial.glofox);
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);

  const sp = useSearchParams();
  const current = parseMessageKey(sp.get('m'), glofoxShown);
  const keys: MessageKey[] = glofoxShown ? ['one-off', 'subscription', 'birthday', 'glofox'] : ['one-off', 'subscription', 'birthday'];
  const stateOf = (k: MessageKey) => (k === 'one-off' ? messageState(oneOff) : k === 'subscription' ? messageState(subscription) : k === 'birthday' ? messageState(birthday.messageTemplate) : Object.values(glofox).some((v) => v.trim()) ? 'Set up' : 'Not set up');

  async function select(next: MessageKey) {
    if (next === current) return;
    if (dirty && !(await confirmDiscard())) return;
    setDirty(false);
    // Put it in the address without asking the server for the page again (the state must be null for Next to sync useSearchParams).
    const url = new URL(window.location.href);
    if (next === 'one-off') url.searchParams.delete('m'); else url.searchParams.set('m', next);
    window.history.replaceState(null, '', url);
  }

  return (
    <div className="space-y-5 pb-6">
      <p className="px-2 pt-5 text-[14px] leading-5 text-site-ink/70">
        Messages sent for you after a payment or on a customer’s birthday. Quick replies for the Inbox are managed in the{' '}
        <Link href={`/admin/studios/${studioId}/inbox`} className="text-site-ink2 underline underline-offset-2 hover:text-site-ink">Inbox</Link>.
      </p>

      <div className="lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-6">
        <nav aria-label="Automatic messages" className="hidden lg:block">
          <Card noPadding>
            <ul className="space-y-0.5 p-2">
              {keys.map((k) => (
                <li key={k}>
                  <button
                    type="button" aria-current={k === current ? 'true' : undefined} onClick={() => void select(k)}
                    className={cn(
                      'flex w-full flex-col items-start rounded-xl px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-site-ink/30',
                      k === current ? 'bg-site-ink/[.06]' : 'hover:bg-site-ink/[.03]',
                    )}
                  >
                    <span className="text-[15px] font-medium leading-5 text-site-ink2">{NAMES[k]}</span>
                    <span className="mt-0.5 text-[13px] leading-4 text-site-ink/60">{stateOf(k)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="lg:hidden">
            <Select aria-label="Message" value={current} onChange={(e) => void select(e.target.value as MessageKey)}>
              {keys.map((k) => <option key={k} value={k}>{NAMES[k]}</option>)}
            </Select>
          </div>

          {(current === 'one-off' || current === 'subscription') && (
            <PaymentEditor
              key={current} kind={current} studioId={studioId} studioSlug={studioSlug} businessName={businessName} currency={currency}
              saved={current === 'one-off' ? oneOff : subscription} onDirty={setDirty}
              onSaved={current === 'one-off' ? setOneOff : setSubscription}
            />
          )}
          {current === 'birthday' && (
            <BirthdayEditor key="birthday" studioId={studioId} businessName={businessName} businessTimezone={businessTimezone} saved={birthday} onSaved={setBirthday} onDirty={setDirty} />
          )}
          {current === 'glofox' && <GlofoxEditor key="glofox" studioId={studioId} studioSlug={studioSlug} saved={glofox} onSaved={setGlofox} onDirty={setDirty} />}
        </div>
      </div>
    </div>
  );
}
