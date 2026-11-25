// Turns the raw error stored on a channel account (set from channels.ErrInvalidCredentials,
// which wraps raw Meta/Twilio/SMTP provider error bodies — HTTP status, provider error code,
// provider error message) into a short, human reason. Mirrors jobFailureReason.ts's pattern:
// never show raw provider/backend error text to studio staff.
export function channelFailureReason(lastError?: string | null): string {
  if (!lastError) return 'Needs attention';
  const raw = lastError.toLowerCase();
  if (raw.includes('token')) return 'Access token expired or was revoked';
  if (raw.includes('invalid or revoked channel credentials') || raw.includes('auth failed') || raw.includes('401')) {
    return 'Connection credentials are invalid';
  }
  return 'Connection error — please reconnect this channel';
}
