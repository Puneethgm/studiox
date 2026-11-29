'use client';

import { Field } from '@/components/ui/Field';
import { FormCard } from '@/components/ui/FormCard';
import { Input } from '@/components/ui/Input';
import { saveSheetsSettings } from '../../actions';
import { failureOf, NETWORK_ERROR, ToggleRow } from './shared';

export interface SyncSettings { spreadsheetId?: string; tabName?: string; active?: boolean }

/** "Copy new leads to a sheet": every new lead is also written as a row in one Google Sheet. */
export function SyncCard({ studioId, initial }: { studioId: string; initial: SyncSettings }) {
  return (
    <FormCard
      title="Copy new leads to a sheet"
      subtitle="Every new lead is also added as a row in a Google Sheet."
      initial={{ spreadsheetId: initial.spreadsheetId ?? '', tabName: initial.tabName || 'Leads', active: !!initial.active && !!initial.spreadsheetId }}
      successMessage="Sheet settings saved"
      validate={(v) => ({ tabName: v.spreadsheetId.trim() && !v.tabName.trim() ? 'Enter the tab name, for example Leads.' : undefined })}
      onSave={async (v) => {
        try {
          const res = await saveSheetsSettings(studioId, { spreadsheetId: v.spreadsheetId.trim(), tabName: v.tabName.trim() || 'Leads', active: v.active });
          if (res.ok) return { ok: true };
          return { ok: false, ...failureOf(res, ['spreadsheetId', 'tabName']) };
        } catch {
          return { ok: false, error: NETWORK_ERROR };
        }
      }}
    >
      {({ values, set, errors }) => {
        const hasId = !!values.spreadsheetId.trim();
        return (
          <>
            <Field label="Spreadsheet ID or URL" error={errors.spreadsheetId} hint="Paste the full Google Sheets link or just the ID. Needed before you can turn this on.">
              {(id, d) => (
                <Input
                  id={id}
                  aria-describedby={d}
                  fieldSize="dense"
                  autoComplete="off"
                  placeholder="Paste a Google Sheets link or ID"
                  value={values.spreadsheetId}
                  invalid={!!errors.spreadsheetId}
                  onChange={(e) => {
                    set('spreadsheetId', e.target.value);
                    if (!e.target.value.trim()) set('active', false); // no sheet, nothing to copy to
                  }}
                />
              )}
            </Field>
            <Field label="Tab name" error={errors.tabName}>
              {(id, d) => (
                <Input
                  id={id}
                  aria-describedby={d}
                  fieldSize="dense"
                  autoComplete="off"
                  placeholder="Leads"
                  disabled={!hasId}
                  value={values.tabName}
                  invalid={!!errors.tabName}
                  onChange={(e) => set('tabName', e.target.value)}
                />
              )}
            </Field>
            <ToggleRow
              title="Turn on"
              description={hasId ? 'Every new lead is also written to this sheet.' : 'Add a spreadsheet ID first.'}
              checked={values.active}
              disabled={!hasId}
              onChange={(next) => set('active', next)}
            />
          </>
        );
      }}
    </FormCard>
  );
}
