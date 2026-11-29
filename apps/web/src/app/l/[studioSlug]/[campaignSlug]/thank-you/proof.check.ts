// Self-check for the thank-you page (screen 46): the proof-of-submission rule and which businesses are tracked.
// `npx tsx "src/app/l/[studioSlug]/[campaignSlug]/thank-you/proof.check.ts"`
import assert from 'node:assert/strict';
import { trackingFor } from '../../../../../lib/publicTracking';
import { brandColor, readableOn } from '../../../../../lib/brand';
import { guardLeft, sentKey } from '../leadRules';
import { PROOF_FOR_MS, countedKey, readProof } from './proof';

const now = 1_800_000_000_000;
const at = (msAgo: number) => String(now - msAgo);

assert.deepEqual(readProof(null, null, now), { show: false, count: false }, 'opened directly');
assert.deepEqual(readProof('', null, now), { show: false, count: false });
assert.deepEqual(readProof('yesterday', null, now), { show: false, count: false });
assert.deepEqual(readProof('0', null, now), { show: false, count: false });
assert.deepEqual(readProof(at(2_000), null, now), { show: true, count: true }, 'just sent');
assert.deepEqual(readProof(at(2_000), at(2_000), now), { show: true, count: false }, 'a refresh does not count again');
assert.deepEqual(readProof(at(2_000), at(9_000_000), now), { show: true, count: true }, 'a later send counts again');
assert.equal(readProof(at(PROOF_FOR_MS), null, now).show, true, 'exactly 30 minutes');
assert.deepEqual(readProof(at(PROOF_FOR_MS + 1), null, now), { show: false, count: false }, 'older than 30 minutes');
assert.equal(readProof(String(now + 30_000), null, now).show, true, 'clock set back a little');
assert.equal(readProof(String(now + 120_000), null, now).show, false);

// The two screens share one stored value: 44 writes the time, and this page never changes it, so its resend guard still works.
assert.ok(guardLeft(at(2_000), now) > 0);
assert.notEqual(countedKey('harbour-cafe', 'weekend-brunch-launch'), sentKey('harbour-cafe', 'weekend-brunch-launch'));

// Tracking is only for the business that asked for it.
assert.deepEqual(trackingFor('fs8-tanjong-pagar'), { gtmId: 'GTM-MFMVVD3D' });
for (const slug of ['harbour-cafe', 'fs8-tanjong-pagar-2', 'constructor', '__proto__', '']) assert.equal(trackingFor(slug), undefined, slug);

// The tick: the brand when it can carry white text, else ink.
const tick = (b: string) => (readableOn(brandColor(b)) === '#ffffff' ? brandColor(b) : '#030302');
assert.equal(tick('#2F5D50'), '#2f5d50');
assert.equal(tick('#F8E9AE'), '#030302');
assert.equal(tick('not a colour'), '#030302');

console.log('thank-you proof ok');
