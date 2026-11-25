// MOCK_MODE safety net — patches window.fetch itself, not just the
// `api()` helper. Several client components call `fetch('/api/...')`
// directly (LLM Monitoring, Settings forms, the Inbox broadcasts panel,
// Social Planner, etc.) instead of going through lib/api.ts's `api()`, so
// those bypass that helper's own mock short-circuit entirely and hit the
// real (nonexistent) backend — which is what produced the 401s. This
// patch catches every /api/* request regardless of how it's called,
// across every page, with one source of truth (./mockFetch.ts).
import { isMockMode, mockFetch } from './mockFetch';

declare global {
  interface Window {
    __mockFetchInstalled?: boolean;
  }
}

if (typeof window !== 'undefined' && isMockMode() && !window.__mockFetchInstalled) {
  window.__mockFetchInstalled = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    let pathname = rawUrl;
    try {
      pathname = new URL(rawUrl, window.location.origin).pathname;
    } catch {
      // Not a parseable URL (relative fragment or similar) — fall through
      // with rawUrl as-is; the /api/ prefix check below still works.
    }

    if (!pathname.startsWith('/api/')) {
      return originalFetch(input, init);
    }

    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const result = mockFetch(method, pathname) ?? {};
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}
