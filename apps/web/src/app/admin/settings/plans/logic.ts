// The Plans & pricing editor's rules (check: `npx tsx src/app/admin/settings/plans/logic.check.ts`).

/** A plan as the API stores it. Unknown fields ride along untouched. */
export type Plan = { name?: string; price?: number; cycle?: string; description?: string; features?: string[]; highlight?: boolean; [k: string]: unknown };

/** A feature row needs its own id: two rows may read the same, and a row keeps its identity while it moves. */
export interface Feature { id: string; text: string }

/** What the panel edits: the price stays text, so a half-typed value isn't NaN. `raw` is the plan as loaded, with its other fields. */
export interface Draft { key: string; raw: Plan; name: string; price: string; cycle: string; description: string; features: Feature[]; highlight: boolean }

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export const toDraft = (p: Plan, key: string): Draft => ({
  key, raw: p, name: str(p.name), price: p.price == null ? '' : String(p.price), cycle: str(p.cycle) || 'monthly', description: str(p.description),
  features: (Array.isArray(p.features) ? p.features : []).map((text, i) => ({ id: `${key}-f${i}`, text: String(text) })),
  highlight: p.highlight === true,
});

/** A new card, as "Add plan" makes it. */
export const newDraft = (key: string): Draft => toDraft({ name: 'New plan', price: 0, cycle: 'monthly', features: [] }, key);

export const toPlan = (d: Draft): Plan => ({
  ...d.raw, name: d.name.trim(), price: Number(d.price), cycle: d.cycle, description: d.description.trim(),
  features: d.features.map((f) => f.text), highlight: d.highlight,
});

export const NAME_ERROR = 'Give each plan its own name';
export const PRICE_ERROR = 'Enter a price like 49 or 49.50';
/** 0 or more, with at most two decimals. */
export const priceOk = (s: string) => /^\d+(\.\d{1,2})?$/.test(s.trim());

export type Errors = Record<string, { name?: string; price?: string }>;
/** Only plans with a problem are listed. */
export function validate(drafts: Draft[]): Errors {
  const uses = new Map<string, number>();
  for (const d of drafts) { const n = d.name.trim().toLowerCase(); uses.set(n, (uses.get(n) ?? 0) + 1); }
  const out: Errors = {};
  for (const d of drafts) {
    const n = d.name.trim().toLowerCase();
    const e: Errors[string] = {};
    if (!n || uses.get(n)! > 1) e.name = NAME_ERROR;
    if (!priceOk(d.price)) e.price = PRICE_ERROR;
    if (e.name || e.price) out[d.key] = e;
  }
  return out;
}

/** "$49", "$49.50", "$1,200": decimals only when there are some. A price still being typed shows "$—". */
export function priceText(price: string): string {
  if (!priceOk(price)) return '$—';
  const n = Number(price);
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function perText(cycle: string): string {
  const c = cycle.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (c === 'monthly') return '/month';
  if (c === 'yearly') return '/year';
  return c === 'one-time' ? 'one time' : `/${c}`;
}

const CYCLES = [['monthly', 'Monthly'], ['yearly', 'Yearly']] as const;
/** The Cycle choices. A stored value keeps its own spelling ("Monthly"), and one we don't offer stays selectable so it isn't lost. */
export function cycleOptions(current: string): [string, string][] {
  const known = CYCLES.map(([v, label]): [string, string] => [current.toLowerCase() === v ? current : v, label]);
  return known.some(([v]) => v === current) ? known : [...known, [current, current]];
}

/** Everything a save would send, in a comparable form: "99" and "99.00" are the same price, a stray space is no change. */
const fingerprint = (d: Draft) =>
  JSON.stringify([d.name.trim(), priceOk(d.price) ? Number(d.price) : d.price, d.cycle.toLowerCase(), d.description.trim(), d.features.map((f) => f.text), d.highlight]);

/** Which plans differ from the saved ones, and how many changes that is in all (a removed plan counts as one). */
export function changesBetween(saved: Draft[], drafts: Draft[]): { edited: Set<string>; count: number } {
  const was = new Map(saved.map((d) => [d.key, fingerprint(d)]));
  const edited = new Set(drafts.filter((d) => was.get(d.key) !== fingerprint(d)).map((d) => d.key));
  const kept = new Set(drafts.map((d) => d.key));
  return { edited, count: edited.size + saved.filter((d) => !kept.has(d.key)).length };
}

/** The saved price, when the price now typed is a different amount. */
export function previousPrice(saved: Draft | undefined, d: Draft): string | null {
  if (!saved || !priceOk(saved.price)) return null;
  return priceOk(d.price) && Number(d.price) === Number(saved.price) ? null : priceText(saved.price);
}

/** Only one plan can be highlighted: turning it on moves it, turning it off leaves none. */
export const setPopular = (drafts: Draft[], key: string, on: boolean): Draft[] =>
  drafts.map((d) => ({ ...d, highlight: on ? d.key === key : d.key === key ? false : d.highlight }));

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
