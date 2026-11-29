// Pure helpers for the CRM page (no React): readiness, validation, mapping tables. Self-check: crm-data.check.ts.
import { OPERATION_CATALOG, type AuthFieldDef, type CrmOperation, type OperationKey } from './types';

export type OpState = 'reviewed' | 'review' | 'missing';

export const opState = (op?: CrmOperation): OpState => (!op ? 'missing' : op.reviewed ? 'reviewed' : 'review');

/** One entry per fixed operation key, in catalogue order: the readiness meter's six segments. */
export function readiness(ops: CrmOperation[] | undefined) {
  const byKey = new Map((ops ?? []).map((o) => [o.operationKey, o]));
  const states = OPERATION_CATALOG.map((c) => opState(byKey.get(c.key)));
  const found = states.filter((s) => s !== 'missing').length;
  const reviewed = states.filter((s) => s === 'reviewed').length;
  return { states, found, reviewed, total: states.length };
}

export const hasOp = (ops: CrmOperation[] | undefined, key: OperationKey) => !!ops?.some((o) => o.operationKey === key);

export const isHttps = (v: string) => { try { return new URL(v).protocol === 'https:'; } catch { return false; } };

/** Field-level errors for the connection-details sheet. Keys: baseUrl, loginPath, field-{index}. */
export function validateDetails(d: { baseUrl: string; authType: string; fields: AuthFieldDef[]; loginPath: string }) {
  const e: Record<string, string> = {};
  if (!isHttps(d.baseUrl.trim())) e.baseUrl = 'Use an https:// address, like https://api.example.com';
  const seen = new Set<string>();
  d.fields.forEach((f, i) => {
    const k = f.key.trim();
    if (!k) e[`field-${i}`] = 'Give this field a key';
    else if (seen.has(k)) e[`field-${i}`] = 'Keys must be unique';
    seen.add(k);
  });
  if (d.authType === 'token_exchange' && !d.loginPath.trim().startsWith('/')) e.loginPath = 'The login path must start with /';
  return e;
}

/** Flat key → path table rows ⇄ the API's mapping object. A mapping with nested values can't be a flat table. */
export const isFlat = (m: Record<string, unknown>) => Object.values(m).every((v) => typeof v === 'string');
export const toRows = (m: Record<string, unknown>) => Object.entries(m).map(([key, path]) => ({ key, path: String(path) }));
export const fromRows = (rows: { key: string; path: string }[]) =>
  Object.fromEntries(rows.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.path]));

export function parseMapping(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

/** "{n} CRMs, {m} businesses" headline pieces. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ───────── Scale: many businesses per CRM ─────────

/** Fixed locale so the server and the browser print the same "1,240". */
export const fmt = (n: number) => n.toLocaleString('en-US');

/** Cable thickness on a log scale: 1.5px for 1 business, 4px for 500 or more. */
export const cableWidth = (n: number) => Math.min(4, Math.max(1.5, 1.5 + (2.5 * Math.log10(Math.max(n, 1))) / Math.log10(500)));

/** Per-business connection checks are only fired for up to this many active businesses; above it the page needs the bulk endpoint. */
export const PER_BUSINESS_LIMIT = 50;
export const CHECK_CONCURRENCY = 6;
export const PAGE_SIZE = 25;

/** Like Promise.allSettled over `items`, but never more than `limit` calls in flight. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out = new Array<PromiseSettledResult<R>>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!).then((value) => ({ status: 'fulfilled', value }) as const, (reason) => ({ status: 'rejected', reason }) as const);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** One row of the "Businesses on {CRM}" sheet. `crmProviderId` / `connectedAt` are missing for unconnected businesses. */
export interface ConnRow { studioId: string; studioName: string; crmProviderId?: string; connectedAt?: string }
/** Ask for one page. `crmProviderId` is a CRM id, or 'none' for the businesses that aren't connected. */
export interface PageQuery { crmProviderId: string; q: string; page: number; sort: 'name' | 'connectedAt'; dir: 'asc' | 'desc' }

/** Filter, sort and cut one page out of rows already in memory (used while the bulk endpoint doesn't exist). */
export function pageRows(rows: ConnRow[], q: PageQuery, size = PAGE_SIZE): { rows: ConnRow[]; total: number } {
  const needle = q.q.trim().toLowerCase();
  const mine = rows.filter((r) => (q.crmProviderId === 'none' ? !r.crmProviderId : r.crmProviderId === q.crmProviderId) && (!needle || r.studioName.toLowerCase().includes(needle)));
  const sign = q.dir === 'asc' ? 1 : -1;
  mine.sort((a, b) => sign * (q.sort === 'name' ? a.studioName.localeCompare(b.studioName) : (a.connectedAt ?? '').localeCompare(b.connectedAt ?? '')));
  return { rows: mine.slice((q.page - 1) * size, q.page * size), total: mine.length };
}

/** What the map needs when it's grouped: a count per CRM, how many aren't connected, and the first few names for the avatar stack. */
export interface Summary { counts: Record<string, number>; unconnected: number; sample: Record<string, { id: string; name: string }[]> }

export function summarize(rows: ConnRow[], providerIds: string[]): Summary {
  const counts = Object.fromEntries(providerIds.map((id) => [id, 0]));
  const sample: Summary['sample'] = Object.fromEntries(providerIds.map((id) => [id, []]));
  let unconnected = 0;
  for (const r of rows) {
    if (r.crmProviderId && r.crmProviderId in counts) {
      counts[r.crmProviderId]!++;
      if (sample[r.crmProviderId]!.length < 4) sample[r.crmProviderId]!.push({ id: r.studioId, name: r.studioName });
    } else unconnected++;
  }
  return { counts, unconnected, sample };
}
