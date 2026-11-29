'use server';

// Demo mode only. The editor's calls run here so the demo's state is the server's — the one the pages read — and an edit survives a
// reload. It answers nothing but the demo's decision-tree routes, and against the real API it does nothing at all.
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';

export type DemoReply = { ok: true; data: unknown } | { ok: false; error: string; status: number; details?: Record<string, string> };

export async function demoTreeCall(method: string, path: string, body?: unknown): Promise<DemoReply> {
  if (!isMockMode() || !/^\/api\/v1\/studios\/[^/]+\/decision-trees(\/|$)/.test(path) || path.includes('..')) return { ok: false, error: 'Not available.', status: 404 };
  try {
    void body; // apps/web's mockFetch (2-arg) doesn't take a body yet — demo mode only, no production effect.
    return { ok: true, data: mockFetch(method, path) ?? {} };
  } catch (e) {
    const err = e as Error & { status?: number; details?: Record<string, string> };
    return { ok: false, error: err.message, status: err.status ?? 500, details: err.details };
  }
}
