'use client';

// One client store for the whole page: providers, operations by provider, connections by business and the
// doc-reading AI config. Every write goes through `api` below, which calls the server action and then updates
// the store, so the switchboard, detail card, Connect card and Add CRM sheet can never disagree (spec 07 §10 bugs 1–4).
// The server component only seeds it; later server re-renders (revalidatePath) never overwrite what the user did.

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import type { Studio } from '@/lib/types';
import {
  activateProvider, connectStudioToProvider, createProviderManually, disconnectStudio, getProviderOperations,
  parseProviderDoc, updateAiTaskConfig, updateOperation, updateProviderDetails, type ActionResult,
} from './actions';
import { checkConnection, loadConnections, queryBulk } from './connections';
import { PER_BUSINESS_LIMIT, pageRows, summarize, type ConnRow, type PageQuery, type Summary } from './crm-data';
import type { AiTaskConfig, ConnState, CrmOperation, CrmProvider, LlmProviderName, OperationKey } from './types';

/** undefined = still loading, 'failed' = the fetch failed (shown with a retry, never as "no operations"). */
export type OpsEntry = CrmOperation[] | 'failed' | undefined;

interface State {
  providers: CrmProvider[];
  ops: Record<string, OpsEntry>;
  /** Per-business connection state. Filled for everyone up to 50 businesses; above that only for businesses looked at. */
  conns: Record<string, ConnState>;
  /** Counts from the bulk endpoint (when it exists). */
  bulk: Summary | null;
  /** More than 50 businesses and no bulk endpoint: counts are unknown. */
  unavailable: boolean;
  /** Bumped on every connection change, so the businesses sheet knows to reload. */
  v: number;
  ai: AiTaskConfig;
  /** The business picked in the Connect card (the switchboard's chips set it too). */
  studioId: string | null;
}

type Act =
  | { t: 'provider'; p: CrmProvider }
  | { t: 'ops'; id: string; ops: OpsEntry }
  | { t: 'op'; op: CrmOperation }
  | { t: 'conn'; studioId: string; c: ConnState }
  | { t: 'conns'; all: Record<string, ConnState> }
  | { t: 'bulk'; s: Summary }
  | { t: 'unavailable' }
  | { t: 'ai'; ai: AiTaskConfig }
  | { t: 'pick'; studioId: string };

function reducer(s: State, a: Act): State {
  switch (a.t) {
    case 'provider': {
      const has = s.providers.some((p) => p.id === a.p.id);
      return { ...s, providers: has ? s.providers.map((p) => (p.id === a.p.id ? a.p : p)) : [a.p, ...s.providers] };
    }
    case 'ops': return { ...s, ops: { ...s.ops, [a.id]: a.ops } };
    case 'op': {
      const cur = s.ops[a.op.crmProviderId];
      const list = Array.isArray(cur) ? cur : [];
      const next = list.some((o) => o.operationKey === a.op.operationKey)
        ? list.map((o) => (o.operationKey === a.op.operationKey ? a.op : o))
        : [...list, a.op];
      return { ...s, ops: { ...s.ops, [a.op.crmProviderId]: next } };
    }
    case 'conn': return { ...s, conns: { ...s.conns, [a.studioId]: a.c }, v: s.v + 1 };
    case 'conns': return { ...s, conns: { ...s.conns, ...a.all }, v: s.v + 1 };
    case 'bulk': return { ...s, bulk: a.s, unavailable: false, v: s.v + 1 };
    case 'unavailable': return { ...s, unavailable: true };
    case 'ai': return { ...s, ai: a.ai };
    case 'pick': return { ...s, studioId: a.studioId };
  }
}

export interface CrmApi {
  loadOps(providerId: string): Promise<void>;
  retryConnection(studioId: string): Promise<void>;
  /** Check one business now if we haven't (the Connect card calls this when a business is picked). */
  ensureConnection(studioId: string): Promise<void>;
  /** One page of connected (or, with crmProviderId 'none', unconnected) businesses. null = can't be listed yet. */
  queryConnections(q: PageQuery): Promise<{ rows: ConnRow[]; total: number } | null>;
  pickStudio(studioId: string): void;
  saveProvider(id: string, input: Parameters<typeof updateProviderDetails>[1]): Promise<ActionResult<CrmProvider>>;
  saveOperation(providerId: string, op: Parameters<typeof updateOperation>[1]): Promise<ActionResult<CrmOperation>>;
  activate(id: string): Promise<ActionResult<undefined>>;
  addByHand(input: Parameters<typeof createProviderManually>[0]): Promise<ActionResult<CrmProvider>>;
  parse(name: string, docText: string): Promise<ActionResult<{ provider: CrmProvider; operations: CrmOperation[] }>>;
  connect(studioId: string, providerId: string, credentials: Record<string, string>): Promise<ActionResult<unknown>>;
  disconnect(studioId: string, providerId: string): Promise<ActionResult<undefined>>;
  saveAi(provider: LlmProviderName, model: string, apiKey: string): Promise<ActionResult<undefined>>;
}

interface Ctx extends State {
  studios: Studio[];
  api: CrmApi;
}

const CrmContext = createContext<Ctx | null>(null);

export function CrmStoreProvider({
  providers, studios, aiConfig, demo = '', children,
}: { providers: CrmProvider[]; studios: Studio[]; aiConfig: AiTaskConfig; /** Mock mode only: a demo variant ("scale") the connection calls pass along. */ demo?: string; children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, (): State => ({
    providers,
    ops: {},
    conns: studios.length <= PER_BUSINESS_LIMIT ? Object.fromEntries(studios.map((s): [string, ConnState] => [s.id, { kind: 'loading' }])) : {},
    bulk: null,
    unavailable: false,
    v: 0,
    ai: aiConfig,
    studioId: studios[0]?.id ?? null,
  }));

  // `api` is stable; it reads the latest state through this ref instead of re-creating itself on every change.
  const stateRef = useRef(state);
  stateRef.current = state;

  const loadOps = useCallback(async (id: string) => {
    dispatch({ t: 'ops', id, ops: undefined });
    const r = await getProviderOperations(id).catch(() => null);
    dispatch({ t: 'ops', id, ops: r?.ok ? r.data : 'failed' });
  }, []);

  const retryConnection = useCallback(async (id: string) => {
    dispatch({ t: 'conn', studioId: id, c: { kind: 'loading' } });
    dispatch({ t: 'conn', studioId: id, c: await checkConnection(id) });
  }, []);

  const ensureConnection = useCallback(async (id: string) => {
    if (stateRef.current.conns[id]) return;
    await retryConnection(id);
  }, [retryConnection]);

  // Who is connected to what: one function, so the bulk endpoint can replace the per-business calls in one place.
  const reload = useCallback(async () => {
    const r = await loadConnections(studios.map((s) => s.id), stateRef.current.providers, demo);
    if (r.kind === 'bulk') dispatch({ t: 'bulk', s: r.summary });
    else if (r.kind === 'each') dispatch({ t: 'conns', all: r.conns });
    else dispatch({ t: 'unavailable' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- studios and demo are seed props
  }, []);

  // On mount: every provider's operations (fills the readiness meters) and the connections, in parallel.
  useEffect(() => {
    providers.forEach((p) => void loadOps(p.id));
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed data only; later prop changes are ignored on purpose
  }, []);

  const api = useMemo<CrmApi>(() => ({
    loadOps,
    retryConnection,
    ensureConnection,
    async queryConnections(q) {
      const st = stateRef.current;
      if (st.bulk) return queryBulk(q, demo);
      if (st.unavailable) return null;
      return pageRows(connRows(studios, st.conns), q);
    },
    pickStudio: (studioId) => dispatch({ t: 'pick', studioId }),
    async saveProvider(id, input) {
      const r = await updateProviderDetails(id, input);
      if (r.ok) dispatch({ t: 'provider', p: r.data });
      return r;
    },
    async saveOperation(providerId, op) {
      const r = await updateOperation(providerId, op);
      if (r.ok) dispatch({ t: 'op', op: r.data });
      return r;
    },
    async activate(id) {
      const r = await activateProvider(id);
      if (r.ok) dispatch({ t: 'provider', p: { ...stateRef.current.providers.find((p) => p.id === id)!, status: 'active' } });
      return r;
    },
    async addByHand(input) {
      const r = await createProviderManually(input);
      if (r.ok) { dispatch({ t: 'provider', p: r.data }); dispatch({ t: 'ops', id: r.data.id, ops: [] }); }
      return r;
    },
    async parse(name, docText) {
      const r = await parseProviderDoc(name, docText);
      if (r.ok) { dispatch({ t: 'provider', p: r.data.provider }); dispatch({ t: 'ops', id: r.data.provider.id, ops: r.data.operations ?? [] }); }
      return r;
    },
    async connect(studioId, providerId, credentials) {
      const r = await connectStudioToProvider(studioId, providerId, credentials);
      if (r.ok) {
        dispatch({ t: 'conn', studioId, c: { kind: 'connected', crmProviderId: providerId, connectedAt: r.data?.connectedAt ?? new Date().toISOString() } });
        if (stateRef.current.bulk) void reload(); // counts live on the server
      }
      return r;
    },
    async disconnect(studioId, providerId) {
      const r = await disconnectStudio(studioId, providerId);
      if (r.ok) {
        dispatch({ t: 'conn', studioId, c: { kind: 'none' } });
        if (stateRef.current.bulk) void reload();
      }
      return r;
    },
    async saveAi(provider, model, apiKey) {
      const r = await updateAiTaskConfig(stateRef.current.ai.purpose || 'crm_doc_parsing', provider, model, apiKey);
      if (r.ok) dispatch({ t: 'ai', ai: { ...stateRef.current.ai, configured: true, provider, model, hasApiKey: apiKey ? true : !!stateRef.current.ai.hasApiKey } });
      return r;
    },
  }), [loadOps, retryConnection, ensureConnection, reload, studios, demo]);

  const value = useMemo(() => ({ ...state, studios, api }), [state, studios, api]);
  return <CrmContext.Provider value={value}>{children}</CrmContext.Provider>;
}

export function useCrm(): Ctx {
  const c = useContext(CrmContext);
  if (!c) throw new Error('useCrm must be used inside <CrmStoreProvider>');
  return c;
}

/** Business rows we know about from the per-business checks (unknown = still loading or failed, left out). */
function connRows(studios: Studio[], conns: Record<string, ConnState>): ConnRow[] {
  return studios.flatMap((s): ConnRow[] => {
    const c = conns[s.id];
    if (!c || c.kind === 'loading' || c.kind === 'failed') return [];
    return [c.kind === 'connected' ? { studioId: s.id, studioName: s.name, crmProviderId: c.crmProviderId, connectedAt: c.connectedAt } : { studioId: s.id, studioName: s.name }];
  });
}

/**
 * Counts for the map, from whichever source we have: the bulk endpoint, or the per-business checks (up to 50).
 * `counts` is null when they can't be known (>50 businesses, no endpoint): show "—".
 */
export function useSummary(): { counts: Record<string, number> | null; unconnected: number | null; sample: Summary['sample']; pending: boolean } {
  const { bulk, unavailable, conns, studios, providers } = useCrm();
  return useMemo(() => {
    if (bulk) return { ...bulk, pending: false };
    if (unavailable) return { counts: null, unconnected: null, sample: {}, pending: false };
    const pending = studios.some((s) => !conns[s.id] || conns[s.id]!.kind === 'loading');
    return { ...summarize(connRows(studios, conns), providers.map((p) => p.id)), pending };
  }, [bulk, unavailable, conns, studios, providers]);
}

export const opsOf = (e: OpsEntry): CrmOperation[] | undefined => (Array.isArray(e) ? e : undefined);

/** The operation for one key, if the provider has it. */
export const findOp = (e: OpsEntry, key: OperationKey) => opsOf(e)?.find((o) => o.operationKey === key);
