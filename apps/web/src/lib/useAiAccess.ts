'use client';

import { useSyncExternalStore } from 'react';

// One shared answer to "does this business get AI replies?" for every screen that shows it (Settings → AI access,
// the Businesses table badges), so they never disagree after a switch is flipped. The server value is the truth on
// a full page load; a switch flipped in this browser session overrides it until the page is reloaded.
const overrides = new Map<string, boolean>();
const listeners = new Set<() => void>();

export function setAiAccess(studioId: string, enabled: boolean) {
  overrides.set(studioId, enabled);
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The effective AI-replies state for a business: this session's last change, else the server's value. */
export function useAiAccess(studioId: string, serverEnabled: boolean): boolean {
  return useSyncExternalStore(
    subscribe,
    () => overrides.get(studioId) ?? serverEnabled,
    () => serverEnabled,
  );
}
