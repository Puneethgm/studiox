// Demo-mode handlers for Business Settings (screen 34): studio identity, contact, money, brand, access, delete, password.
// Return `undefined` for anything you don't handle, so the rest of mockFetch still sees it.
// Keep state in module-level variables, keyed by business id, so create/edit/delete can be seen working.
// Note: server components and Server Actions run on the server (one memory); `api()` calls from client components run in the
// browser (another). Keep a section's reads and writes on the same side so a refresh shows what was saved.
//
// Answers: GET and PATCH/PUT /api/v1/me/studios/:id (every section's writes to the business land here, so secrets, hours and
// media are merged too), POST …/delete-account/request and POST /api/v1/auth/password. Logo uploads are not answered here:
// POST …/social-posts/upload-image already returns a real `mediaUrl` (mockFetch's mutateSocial), and the Social planner relies on its rules.
import { MOCK_STUDIOS } from './fixtures';

type Patch = Record<string, unknown>;

// One map for the whole process: the server renders pages and runs Server Actions from separate module copies, so a plain
// module-level Map would let a save and the next render see different data. (In the browser there is only one copy.)
const g = globalThis as typeof globalThis & { __mockStudioPatches?: Map<string, Patch> };
const overrides = (g.__mockStudioPatches ??= new Map<string, Patch>());

/** The business as Settings sees it: the fixture plus everything saved since. Other Settings mock modules read and write studio fields through these two. */
export function getMockStudio(id: string) {
  const base = MOCK_STUDIOS.find((s) => s.id === id) ?? MOCK_STUDIOS[0]!;
  return { ...base, ...overrides.get(base.id) } as typeof base & Record<string, unknown>;
}
export function patchMockStudio(id: string, patch: Record<string, unknown>) {
  overrides.set(id, { ...overrides.get(id), ...patch });
}

// Secrets are write-only: the API answers with a "has…" flag, never the value.
const SECRET_FLAGS: Record<string, string> = { metaAppSecret: 'hasMetaAppSecret', googleClientSecret: 'hasGoogleClientSecret', googleDeveloperToken: 'hasGoogleDeveloperToken' };
const READ_ONLY = new Set(['id', 'slug', 'createdAt']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const refuse = (status: number, message: string, details?: Record<string, string>) => Object.assign(new Error(message), { status, details });

export function mockGeneral(method: string, path: string, _q: URLSearchParams, body: unknown): unknown {
  const m = method.toUpperCase();
  const b = (body ?? {}) as Record<string, unknown>;

  // Change password. Demo rules: type "wrong" as the current password to see the server's error under that field.
  if (m === 'POST' && path === '/api/v1/auth/password') {
    const { currentPassword = '', newPassword = '', confirmPassword = '' } = b as Record<string, string>;
    const details: Record<string, string> = {};
    if (!currentPassword) details.currentPassword = 'Enter your current password.';
    else if (currentPassword === 'wrong') details.currentPassword = 'That isn’t your current password.';
    if (newPassword.length < 8) details.newPassword = 'Use at least 8 characters.';
    else if (newPassword === currentPassword) details.newPassword = 'Choose a password you haven’t used before.';
    if (confirmPassword !== newPassword) details.confirmPassword = 'Passwords don’t match.';
    if (Object.keys(details).length) throw refuse(422, 'Check the highlighted fields.', details);
    return { ok: true };
  }

  const hit = path.match(/^\/api\/v1\/me\/studios\/([^/]+)(\/delete-account\/request)?$/);
  if (!hit || !MOCK_STUDIOS.some((s) => s.id === hit[1])) return undefined;
  const id = hit[1]!;

  // Request to delete the business: only emails a confirmation link, nothing is deleted. An address containing "fail" is the 502 demo.
  if (hit[2]) {
    if (m !== 'POST') return undefined;
    const email = String(b.email ?? '').trim();
    if (b.confirm !== true) throw refuse(422, 'Confirm that you want to delete this business.');
    if (!EMAIL.test(email)) throw refuse(422, 'Enter a valid email address.', { email: 'Enter a valid email address.' });
    if (/fail/i.test(email)) throw refuse(502, 'We couldn’t send the confirmation email. Try again in a moment.');
    return { ok: true };
  }

  if (m === 'GET') return getMockStudio(id);
  if (m === 'PATCH' || m === 'PUT') {
    const patch: Patch = {};
    for (const [k, v] of Object.entries(b)) {
      if (v === undefined || READ_ONLY.has(k)) continue;
      if (SECRET_FLAGS[k]) { if (v) patch[SECRET_FLAGS[k]!] = true; continue; }
      patch[k] = k === 'trialAmountSgd' ? Math.max(0, Math.round(Number(v) || 0)) : v;
    }
    patchMockStudio(id, { ...patch, updatedAt: new Date().toISOString() });
    return { ok: true, ...getMockStudio(id) };
  }
  return undefined;
}
