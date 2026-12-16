'use client';

import { useState } from 'react';
import { LoadError } from '@/app/admin/settings/alerts/LoadError';
import { Card } from '@/components/ui/Card';
import { Field, SwitchRow, TextField } from '@/components/ui/Field';
import { FormCard } from '@/components/ui/FormCard';
import { FIELD_GRID } from '../messaging/NumberField';
import { GlofoxLoginCard } from './GlofoxLoginCard';
import type { GlofoxStatus } from './glofoxLogin';
import { saveGlofoxFirstVisit, saveIntegrations, type IntegrationFields } from './actions';
import { SecretRow } from './SecretRow';

export interface IntegrationsData {
  metaAppId: string; hasMetaAppSecret: boolean;
  googleClientId: string; hasGoogleClientSecret: boolean; hasGoogleDeveloperToken: boolean;
}
/** `show`: the business has a Glofox connection (or the switch is already on). `enabled` is null when it couldn't be read. */
export interface GlofoxData { show: boolean; enabled: boolean | null }

type Saved = IntegrationsData;

export function IntegrationsClient({ studioId, studioSlug, initial, glofox, glofoxLogin }: { studioId: string; studioSlug: string; initial: IntegrationsData; glofox: GlofoxData; glofoxLogin: GlofoxStatus | null }) {
  const [saved, setSaved] = useState<Saved>(initial);
  // A new key remounts a card after a save, so a secret that was just typed disappears from the page and shows as "Saved ••••".
  const [metaKey, setMetaKey] = useState(0);
  const [googleKey, setGoogleKey] = useState(0);

  // Only what changed goes to the API; an empty secret means "keep the saved one".
  const changes = (pairs: [keyof IntegrationFields, string, string?][]): IntegrationFields =>
    Object.fromEntries(pairs.filter(([, now, was]) => (was === undefined ? now.trim() !== '' : now.trim() !== was)).map(([k, now]) => [k, now.trim()]));

  return (
    <div className="space-y-4">
      <FormCard
        key={`meta-${metaKey}`}
        title="Meta app"
        subtitle="Use your own Meta developer app for Facebook and Instagram."
        initial={{ metaAppId: saved.metaAppId, metaAppSecret: '' }}
        onSave={async (v) => {
          const res = await saveIntegrations(studioId, studioSlug, changes([['metaAppId', v.metaAppId, saved.metaAppId], ['metaAppSecret', v.metaAppSecret]]));
          if (res.ok) { setSaved((s) => ({ ...s, metaAppId: v.metaAppId.trim(), hasMetaAppSecret: s.hasMetaAppSecret || v.metaAppSecret.trim() !== '' })); setMetaKey((k) => k + 1); }
          return res;
        }}
      >
        {({ values, set, errors }) => (
          <div className={FIELD_GRID}>
            <Field label="App ID" hint="Your Meta developer app’s ID." error={errors.metaAppId}>
              {(id, describedBy) => (
                <TextField id={id} aria-describedby={describedBy} fieldSize="dense" autoComplete="off" spellCheck={false} placeholder="e.g. 2405726999940224"
                  value={values.metaAppId} onChange={(e) => set('metaAppId', e.target.value)} invalid={!!errors.metaAppId} />
              )}
            </Field>
            <SecretRow
              label="App secret" saved={saved.hasMetaAppSecret} value={values.metaAppSecret} onChange={(x) => set('metaAppSecret', x)} error={errors.metaAppSecret}
              placeholder="e.g. d2d2fad32…" hint="Stored encrypted. Used only on our servers to sign requests and check webhook events."
            />
          </div>
        )}
      </FormCard>

      <FormCard
        key={`google-${googleKey}`}
        title="Google Ads"
        subtitle="Use your own Google Ads app to connect your Google Ads account."
        initial={{ googleClientId: saved.googleClientId, googleClientSecret: '', googleDeveloperToken: '' }}
        onSave={async (v) => {
          const res = await saveIntegrations(studioId, studioSlug, changes([['googleClientId', v.googleClientId, saved.googleClientId], ['googleClientSecret', v.googleClientSecret], ['googleDeveloperToken', v.googleDeveloperToken]]));
          if (res.ok) {
            setSaved((s) => ({ ...s, googleClientId: v.googleClientId.trim(), hasGoogleClientSecret: s.hasGoogleClientSecret || v.googleClientSecret.trim() !== '', hasGoogleDeveloperToken: s.hasGoogleDeveloperToken || v.googleDeveloperToken.trim() !== '' }));
            setGoogleKey((k) => k + 1);
          }
          return res;
        }}
      >
        {({ values, set, errors }) => (
          <div className={FIELD_GRID}>
            <Field label="Client ID" hint="The OAuth client ID for your Google Ads app." error={errors.googleClientId}>
              {(id, describedBy) => (
                <TextField id={id} aria-describedby={describedBy} fieldSize="dense" autoComplete="off" spellCheck={false} placeholder="e.g. 123456789-abc.apps.googleusercontent.com"
                  value={values.googleClientId} onChange={(e) => set('googleClientId', e.target.value)} invalid={!!errors.googleClientId} />
              )}
            </Field>
            <SecretRow
              label="Client secret" saved={saved.hasGoogleClientSecret} value={values.googleClientSecret} onChange={(x) => set('googleClientSecret', x)} error={errors.googleClientSecret}
              placeholder="GOCSPX-…" hint="Stored encrypted. The OAuth client secret for your Google Ads app."
            />
            <SecretRow
              label="Developer token" saved={saved.hasGoogleDeveloperToken} value={values.googleDeveloperToken} onChange={(x) => set('googleDeveloperToken', x)} error={errors.googleDeveloperToken}
              hint="Stored encrypted. Required to call the Google Ads API."
            />
          </div>
        )}
      </FormCard>

      {glofoxLogin && <GlofoxLoginCard key={`${glofoxLogin.state}-${glofoxLogin.connected}`} studioId={studioId} status={glofoxLogin} />}

      {glofox.show && (glofox.enabled === null ? (
        <Card title="Glofox" serifTitle>
          <LoadError title="Couldn’t load the Glofox setting" message="The first-visit message setting didn’t load." />
        </Card>
      ) : (
        <FormCard
          title="Glofox"
          initial={{ enabled: glofox.enabled }}
          onSave={(v) => saveGlofoxFirstVisit(studioId, v.enabled)}
        >
          {({ values, set }) => (
            <SwitchRow
              title="First-visit message"
              description="Send a WhatsApp message to customers after their first visit recorded in Glofox. Only covers visits from the moment you turn it on."
              checked={values.enabled}
              onChange={(next) => set('enabled', next)}
            />
          )}
        </FormCard>
      ))}
    </div>
  );
}
