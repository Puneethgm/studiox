import type { BadgeTone } from '@/components/ui/Badge';
import { NO_DATE, relativeTime } from '@/lib/datetime';
import type { AIModel, AIProvider, AIProviderConfig } from '../ai-provider-actions';

export type ProviderMeta = { id: AIProvider; label: string; keyPrefix: string };

/** The four providers, in the order the reply waterfall tries them (fixed in the code, so no reorder controls). */
export const PROVIDERS: ProviderMeta[] = [
  { id: 'groq', label: 'Groq', keyPrefix: 'gsk_...' },
  { id: 'gemini', label: 'Gemini', keyPrefix: 'AIzaSy...' },
  { id: 'claude', label: 'Claude', keyPrefix: 'sk-ant-...' },
  { id: 'openai', label: 'OpenAI', keyPrefix: 'sk-...' },
];

export const isProvider = (v: unknown): v is AIProvider => PROVIDERS.some((p) => p.id === v);

/** A provider the API left out is simply absent from the map (its row reads "Not set up"). */
export type ProviderMap = Partial<Record<AIProvider, AIProviderConfig>>;

export const emptyConfig = (provider: AIProvider): AIProviderConfig => ({ provider, hasApiKey: false, models: [] });

export function toMap(list: AIProviderConfig[]): ProviderMap {
  const map: ProviderMap = {};
  for (const p of list) if (isProvider(p?.provider)) map[p.provider] = { ...p, models: p.models ?? [] };
  return map;
}

export type ProviderStatus = 'active' | 'failing' | 'disabled' | 'none' | 'unset';

export function statusOf(c?: AIProviderConfig): ProviderStatus {
  if (!c) return 'unset';
  if (!c.hasApiKey) return 'none';
  if (c.keyStatus === 'disabled') return 'disabled';
  if (c.keyStatus === 'failing') return 'failing';
  return 'active';
}

export const STATUS_PILL: Record<ProviderStatus, { label: string; tone: BadgeTone }> = {
  active: { label: 'Active', tone: 'success' },
  failing: { label: 'Failing', tone: 'danger' },
  disabled: { label: 'Disabled', tone: 'neutral' },
  none: { label: 'No key', tone: 'neutral' },
  unset: { label: 'Not set up', tone: 'neutral' },
};

/** Which provider opens first: the first Failing one, else the first without a key, else the first. */
export function defaultProvider(map: ProviderMap): AIProvider {
  const ids = PROVIDERS.map((p) => p.id);
  const is = (id: AIProvider, ...s: ProviderStatus[]) => s.includes(statusOf(map[id]));
  return ids.find((id) => is(id, 'failing')) ?? ids.find((id) => is(id, 'none', 'unset')) ?? ids[0]!;
}

/** The list row's model cell: the first enabled model with "+n" for the rest, or the first saved one marked "(off)". */
export function modelSummary(c?: AIProviderConfig): { name: string; extra: string } | null {
  const models = c?.models ?? [];
  const on = models.filter((m) => m.enabled);
  if (on[0]) return { name: on[0].modelName, extra: on.length > 1 ? `+${on.length - 1}` : '' };
  const first = models.find((m) => m.id) ?? models[0];
  return first ? { name: first.modelName, extra: '(off)' } : null;
}

/** "2h ago", "just now" or a date: how long since `iso` ("" when missing). */
export function since(iso?: string): string {
  if (!iso) return '';
  const r = relativeTime(iso);
  if (r === NO_DATE) return '';
  if (r === 'now') return 'just now';
  return /^\d+[mhd]$/.test(r) ? `${r} ago` : r;
}

/** The most recent failed test among a provider's models (what the red band quotes). */
export function lastFailure(c: AIProviderConfig): AIModel | undefined {
  const at = (m: AIModel) => Date.parse(m.lastTestedAt ?? '') || 0;
  return c.models.filter((m) => m.lastTestError).sort((a, b) => at(b) - at(a))[0];
}

/** `data-tip` text: a heading line, then the message wrapped to short lines (the tooltip never wraps by itself). */
export function tipText(heading: string, text: string, width = 52): string {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + word.length + 1 > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return [heading, ...lines.slice(0, 5)].join('\n');
}
