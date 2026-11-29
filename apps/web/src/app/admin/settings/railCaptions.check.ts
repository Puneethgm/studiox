// Self-check for the settings rail captions: `npx tsx src/app/admin/settings/railCaptions.check.ts`
import assert from 'node:assert/strict';
import { railCaptions } from './railCaptions';

const key = (keyStatus: string, hasApiKey = true) => ({ provider: 'groq', hasApiKey, keyStatus, models: [] });
const all = railCaptions([
  { providers: [key('failing'), key('active'), key('failing', false)] },
  { alerts: [{ id: '1' }, { id: '2', resolvedAt: '2026-11-01T00:00:00Z' }] },
  { studios: [{ aiAccessEnabled: true }, { aiAccessEnabled: false }, {}] },
  [{}, {}, {}, {}],
  { configured: true },
]);
assert.deepEqual(all, {
  'ai-providers': { text: '1 failing', dot: 'rose' }, // a provider without a key can't be "failing"
  alerts: { text: '1 open', dot: 'rose' },
  'ai-access': { text: '2 of 3 on' }, // a missing flag means on, as on the AI access page
  plans: { text: '4 plans' },
  'google-sheets': { text: 'Connected', dot: 'mint' },
});

assert.deepEqual(railCaptions([{ providers: [key('active')] }, { alerts: [] }, { studios: [] }, [{}], { configured: false }]), {
  'ai-providers': { text: 'All healthy' }, alerts: { text: 'No open alerts' }, 'ai-access': { text: '0 of 0 on' }, plans: { text: '1 plan' }, 'google-sheets': { text: 'Not set up' },
});

// A failed read (undefined), or `{}` from an endpoint that answered with nothing, gives no caption at all.
assert.deepEqual(railCaptions([undefined, undefined, undefined, undefined, undefined]), {});
assert.deepEqual(railCaptions([{}, {}, {}, {}, {}]), {});
assert.deepEqual(Object.keys(railCaptions([undefined, { alerts: [] }, undefined, [], undefined])), ['alerts', 'plans']);

console.log('settings rail captions ok');
