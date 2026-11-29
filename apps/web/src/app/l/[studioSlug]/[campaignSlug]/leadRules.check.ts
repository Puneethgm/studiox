// Self-check for the lead form's rules: `npx tsx "src/app/l/[studioSlug]/[campaignSlug]/leadRules.check.ts"`.
import assert from 'node:assert';
import { RESEND_GUARD_MS, fieldError, guardLeft, serverFieldErrors, validateLead } from './leadRules';

const good = { firstName: 'Maya', lastName: 'Chen', email: 'maya.chen@example.com', phone: '+65 8123 4567', choice: 'Brunch for 4', notes: '' };
assert.deepEqual(validateLead(good), {});
assert.deepEqual(Object.keys(validateLead({ ...good, firstName: ' ', lastName: '', email: 'maya.chen@example', phone: '12345' })), ['firstName', 'lastName', 'email', 'phone']);
assert.equal(fieldError('email', 'maya.chen@example'), 'Enter a valid email, like name@example.com');
// phone: 6-15 digits once spaces, dashes, brackets and a leading + are removed
for (const ok of ['123456', '000000', '+65 8123-4567', '(+65) 8123 4567', '[02] 9374 4000', '123456789012345']) assert.equal(fieldError('phone', ok), undefined, ok);
for (const bad of ['', '12345', '1234567890123456', '8123.4567', 'call me', '65+81234567', '++6581234567']) assert.ok(fieldError('phone', bad), bad);
// notes and the select are never client errors
assert.equal(fieldError('notes', ''), undefined);
assert.equal(fieldError('choice', ''), undefined);

// server 422 details keep the server's wording, under the form's own field names
assert.deepEqual(serverFieldErrors({ email: 'Taken.', fitnessPlan: 'Pick one.', goals: 'Too long.' }), { email: 'Taken.', choice: 'Pick one.', notes: 'Too long.' });
assert.deepEqual(serverFieldErrors({ captcha: 'x', toString: 'y', email: 5 }), {});
assert.deepEqual(serverFieldErrors(undefined), {});

// the 30 s "already sent" guard
assert.equal(guardLeft(String(1_000_000), 1_000_000), RESEND_GUARD_MS);
assert.equal(guardLeft(String(1_000_000), 1_000_000 + 29_000), 1_000);
assert.equal(guardLeft(String(1_000_000), 1_000_000 + 30_000), 0);
for (const junk of [null, '', 'abc', String(2_000_000)]) assert.equal(guardLeft(junk, 1_000_000), 0, String(junk));
console.log('lead rules: ok');
