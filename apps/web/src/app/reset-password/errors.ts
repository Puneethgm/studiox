// Where a server `details` message from POST /auth/reset-password belongs. Pure, so publicRecovery.check.ts can run it.
export type ResetField = 'newPassword' | 'confirmPassword' | 'token' | 'general';
export type ResetErrors = Record<ResetField, string[]>;

/** The API names its fields like the request body (`newPassword`, `confirmPassword`); tolerate snake_case and a bare `password`. */
export function fieldFor(key: string): ResetField {
  const k = key.toLowerCase().replace(/[^a-z]/g, '');
  if (k === 'token') return 'token';
  if (k.startsWith('confirm')) return 'confirmPassword';
  if (k.includes('password')) return 'newPassword';
  return 'general';
}

/** Every non-empty message, under its own field (not only the first one). */
export function sortDetails(details: Record<string, string>): ResetErrors {
  const out: ResetErrors = { newPassword: [], confirmPassword: [], token: [], general: [] };
  for (const [key, message] of Object.entries(details)) if (message) out[fieldFor(key)].push(message);
  return out;
}
