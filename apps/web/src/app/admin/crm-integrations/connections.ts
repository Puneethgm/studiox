// Loading who is connected to what. ONE entry point, `loadConnections()`, so the day the bulk endpoint exists only this
// file changes (see listCrmConnections in actions.ts for its shape). Today it:
//   1. tries the bulk endpoint; if it answers with counts, that is the whole load (3 small requests, one per CRM);
//   2. otherwise asks about each business, at most 6 at a time, for up to 50 active businesses;
//   3. above 50 it fires nothing: counts show "—" with a note, rather than 100+ requests.

import { getStudioConnection, listCrmConnections } from './actions';
import { CHECK_CONCURRENCY, PAGE_SIZE, PER_BUSINESS_LIMIT, mapPool, type PageQuery, type Summary } from './crm-data';
import type { ConnState, CrmProvider } from './types';

export type Loaded =
  | { kind: 'bulk'; summary: Summary }
  | { kind: 'each'; conns: Record<string, ConnState> }
  | { kind: 'unavailable' };

/** One business. A failed call is "failed" (shown as "Couldn't check"), never "not connected". */
export async function checkConnection(studioId: string): Promise<ConnState> {
  const r = await getStudioConnection(studioId).catch(() => null);
  if (!r || !r.ok) return { kind: 'failed' };
  const c = r.data.connected ? r.data.connection : undefined;
  return c ? { kind: 'connected', crmProviderId: c.crmProviderId, connectedAt: c.connectedAt } : { kind: 'none' };
}

export async function loadConnections(studioIds: string[], providers: CrmProvider[], demo = ''): Promise<Loaded> {
  const summary = await loadSummary(providers, demo);
  if (summary) return { kind: 'bulk', summary };
  if (studioIds.length > PER_BUSINESS_LIMIT) return { kind: 'unavailable' };
  const settled = await mapPool(studioIds, CHECK_CONCURRENCY, checkConnection);
  return { kind: 'each', conns: Object.fromEntries(studioIds.map((id, i): [string, ConnState] => { const r = settled[i]!; return [id, r.status === 'fulfilled' ? r.value : { kind: 'failed' }]; })) };
}

async function loadSummary(providers: CrmProvider[], demo: string): Promise<Summary | null> {
  if (providers.length === 0) return null;
  const ask = (crmProviderId: string) => listCrmConnections({ crmProviderId, q: '', page: 1, pageSize: 4, sort: 'connectedAt', dir: 'asc', demo }).catch(() => null);
  const first = await ask(providers[0]!.id);
  if (!first || !first.ok || !first.data || typeof first.data !== 'object' || !('counts' in first.data)) return null; // no endpoint yet
  const rest = await Promise.all(providers.slice(1).map((p) => ask(p.id)));
  const pages = [first, ...rest];
  return {
    counts: first.data.counts,
    unconnected: first.data.unconnected,
    sample: Object.fromEntries(providers.map((p, i) => {
      const pg = pages[i];
      return [p.id, pg && pg.ok && pg.data ? pg.data.rows.map((r) => ({ id: r.studioId, name: r.studioName })) : []];
    })),
  };
}

/** One page for the "Businesses on {CRM}" sheet from the bulk endpoint (null = not available). */
export async function queryBulk(q: PageQuery, demo = '') {
  const r = await listCrmConnections({ ...q, pageSize: PAGE_SIZE, demo }).catch(() => null);
  return r && r.ok && r.data && 'rows' in r.data ? { rows: r.data.rows, total: r.data.total } : null;
}
