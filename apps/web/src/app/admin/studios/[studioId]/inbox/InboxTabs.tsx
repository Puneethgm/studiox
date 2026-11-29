'use client';

import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { TABS } from './logic';
import type { InboxTab } from './model';

/** The Inbox's four sections, in the top bar: a segmented control, or a Select on phones so it can't cover the title. */
export function InboxTabs({ value, onChange }: { value: InboxTab; onChange: (tab: InboxTab) => void }) {
  return (
    <>
      <Tabs variant="ink" label="Inbox sections" items={TABS} value={value} onChange={onChange} className="max-sm:hidden" />
      <Select aria-label="Inbox section" fieldSize="sm" className="w-auto max-w-full rounded-full font-medium sm:hidden" value={value} onChange={(e) => onChange(e.target.value as InboxTab)}>
        {TABS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
      </Select>
    </>
  );
}
