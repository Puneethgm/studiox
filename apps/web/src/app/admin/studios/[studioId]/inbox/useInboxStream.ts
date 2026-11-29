'use client';

import { useEffect, useRef, useState } from 'react';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { SSEEvent } from './model';

const KINDS: SSEEvent['kind'][] = ['message.received', 'message.sent', 'message.status_updated', 'conversation.updated'];

/**
 * The live stream. `connected` is false while it's down (the browser retries on its own); `onBack` runs when it returns,
 * to pick up what was missed. Demo mode has no stream: fire one from the console with
 * `dispatchEvent(new CustomEvent('mock:inbox', { detail: { kind: 'message.received', conversationId: 'conv-1' } }))`, and drop or
 * restore it with `dispatchEvent(new CustomEvent('mock:inbox-stream', { detail: { connected: false } }))`.
 */
export function useInboxStream(studioId: string, onEvent: (e: SSEEvent) => void, onBack: () => void) {
  const [connected, setConnected] = useState(true);
  const handlers = useRef({ onEvent, onBack });
  handlers.current = { onEvent, onBack };

  useEffect(() => {
    let down = false;
    const up = () => { setConnected(true); if (down) handlers.current.onBack(); down = false; };
    const lost = () => { down = true; setConnected(false); };
    const take = (e: Partial<SSEEvent>) => { if (e.studioId === studioId && e.conversationId) handlers.current.onEvent(e as SSEEvent); };

    if (isMockMode()) {
      const event = (e: Event) => take({ studioId, ...(e as CustomEvent<Partial<SSEEvent>>).detail });
      const state = (e: Event) => ((e as CustomEvent<{ connected: boolean }>).detail.connected ? up() : lost());
      window.addEventListener('mock:inbox', event);
      window.addEventListener('mock:inbox-stream', state);
      return () => { window.removeEventListener('mock:inbox', event); window.removeEventListener('mock:inbox-stream', state); };
    }
    const source = new EventSource(`/api/v1/studios/${studioId}/messaging/stream`, { withCredentials: true });
    const message = (e: MessageEvent) => { try { take(JSON.parse(e.data) as SSEEvent); } catch { /* ignore a malformed event */ } };
    KINDS.forEach((k) => source.addEventListener(k, message));
    source.onopen = up;
    source.onerror = lost;
    return () => source.close();
  }, [studioId]);

  return connected;
}
