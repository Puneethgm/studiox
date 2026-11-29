// The one-line status under each name in the settings rail, from what the sections already read
// (check: `npx tsx src/app/admin/settings/railCaptions.check.ts`). A source that failed or came back in another shape
// gives no caption: nothing is guessed.
import { statusOf } from './ai-providers/providerState';
import type { AIProviderConfig, PlatformAlert } from './ai-provider-actions';
import type { Studio } from '@/lib/types';

export type Caption = { text: string; dot?: 'rose' | 'mint' };
export type Captions = Partial<Record<string, Caption>>;

/** The five reads, in the order the layout makes them. */
export const RAIL_SOURCES = [
  '/api/v1/admin/ai-providers',
  '/api/v1/admin/ai-providers/alerts',
  '/api/v1/admin/studios',
  '/api/v1/public/platform/plans',
  '/api/v1/admin/google-credentials',
] as const;

const list = <T,>(v: unknown): T[] | null => (Array.isArray(v) ? (v as T[]) : null);
const field = (v: unknown, k: string): unknown => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined);

/** `results[i]` answers `RAIL_SOURCES[i]`; `undefined` stands for a failed read. */
export function railCaptions([providers, alerts, studios, plans, google]: unknown[]): Captions {
  const out: Captions = {};
  const keys = list<AIProviderConfig>(field(providers, 'providers'));
  if (keys) {
    const failing = keys.filter((p) => statusOf({ ...p, models: p.models ?? [] }) === 'failing').length;
    out['ai-providers'] = failing ? { text: `${failing} failing`, dot: 'rose' } : { text: 'All healthy' };
  }
  const raised = list<PlatformAlert>(field(alerts, 'alerts'));
  if (raised) {
    const open = raised.filter((a) => !a.resolvedAt).length;
    out.alerts = open ? { text: `${open} open`, dot: 'rose' } : { text: 'No open alerts' };
  }
  const businesses = list<Studio>(field(studios, 'studios'));
  if (businesses) out['ai-access'] = { text: `${businesses.filter((s) => s.aiAccessEnabled !== false).length} of ${businesses.length} on` };
  const tiers = list(plans);
  if (tiers) out.plans = { text: `${tiers.length} ${tiers.length === 1 ? 'plan' : 'plans'}` };
  const configured = field(google, 'configured');
  if (typeof configured === 'boolean') out['google-sheets'] = configured ? { text: 'Connected', dot: 'mint' } : { text: 'Not set up' };
  return out;
}
