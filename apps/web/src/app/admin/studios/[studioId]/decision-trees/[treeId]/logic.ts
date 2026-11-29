// The tree editor's pure rules (no React): the words on a step's card, the step form and what it sends, where a step goes on the
// canvas, sibling order, and reading a test result. logic.check.ts runs them.
import dagre from '@dagrejs/dagre';
import type { ConditionType, DecisionTree, NodeAction, SimulateResult, TreeNode } from '@/lib/types';
import { statusLabel } from '../(list)/logic';

export { statusLabel };

// ───────── Labels ─────────

export const ACTIONS: NodeAction[] = ['reply', 'escalate_human', 'book_trial', 'send_link', 'change_status'];
export const ACTION_LABELS: Record<NodeAction, string> = {
  reply: 'Send a reply', escalate_human: 'Hand over to a person', book_trial: 'Book trial', send_link: 'Send a link', change_status: 'Change stage',
};
export const ACTION_HINTS: Record<NodeAction, string> = {
  reply: 'Answer with a message', escalate_human: 'A teammate takes the chat', book_trial: 'Book them in', send_link: 'Share a link with a message', change_status: 'Move the lead in your pipeline',
};

export const CONDITIONS: ConditionType[] = ['keyword', 'intent', 'sentiment', 'lead_status', 'default'];
export const CONDITION_LABELS: Record<ConditionType, string> = {
  keyword: 'Contains keywords', intent: 'Is about a topic (AI)', sentiment: 'Has a mood', lead_status: 'Comes from a lead at a stage', default: 'Anything else (catch-all)',
};

/** The topic values today's editor offers (what the API supports isn't confirmed), with plain labels. */
export const INTENTS: [string, string][] = [
  ['greeting', 'Greeting'], ['pricing_question', 'Prices'], ['booking_inquiry', 'Booking enquiry'], ['complaint', 'Complaint'],
  ['location', 'Location'], ['hours', 'Opening hours'], ['off_topic', 'Something else'],
];
export const MOODS: [string, string][] = [['positive', 'Positive'], ['neutral', 'Neutral'], ['negative', 'Negative']];

/** "catering_enquiry" → "Catering enquiry". */
export const humanise = (v: string) => { const t = v.replace(/_/g, ' ').trim(); return t ? t[0]!.toUpperCase() + t.slice(1) : ''; };
export const intentLabel = (v: string) => INTENTS.find(([k]) => k === v)?.[1] ?? humanise(v);
const moodLabel = (v: string) => MOODS.find(([k]) => k === v)?.[1] ?? humanise(v);

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** "All leads", "New leads", "New or Contacted leads", "New, Contacted or Member leads". */
export function startWho(statuses: string[] | null | undefined): string {
  const l = (statuses ?? []).map(statusLabel);
  if (l.length === 0) return 'All leads';
  return `${l.length === 1 ? l[0] : `${l.slice(0, -1).join(', ')} or ${l[l.length - 1]}`} leads`;
}

/** Card line 2: when the step fires, in the form's words. */
export function conditionLine(n: Pick<TreeNode, 'conditionType' | 'conditionValue'>): string {
  const v = n.conditionValue ?? {};
  const or = (s: string) => s || '(none yet)';
  switch (n.conditionType) {
    case 'keyword': return `Says: ${or(list(v.keywords).join(', '))}`;
    case 'intent': return `Topic: ${or(intentLabel(text(v.intent)))}`;
    case 'sentiment': return `Mood: ${or(moodLabel(text(v.sentiment)))}`;
    case 'lead_status': return `Stage is: ${or(list(v.statuses).map(statusLabel).join(', '))}`;
    default: return 'Anything else';
  }
}

const quoted = (s: string) => `“${s.replace(/\s+/g, ' ').trim()}”`;
export const shortUrl = (u: string) => u.replace(/^https?:\/\//i, '');

/** Card line 3: what it does. Only messages go in quotes. */
export function actionLine(n: Pick<TreeNode, 'action' | 'replyTemplate' | 'actionValue'>): string {
  const msg = n.replyTemplate?.trim() ?? '';
  const and = (s: string) => (msg ? `${s} ${quoted(msg)}` : s);
  switch (n.action) {
    case 'reply': return msg ? quoted(msg) : 'No reply written yet';
    case 'escalate_human': return and('Hands over to a person');
    case 'book_trial': return 'Book trial';
    case 'send_link': { const url = text(n.actionValue?.url).trim(); return `Sends a link: ${url ? shortUrl(url) : '(none yet)'}`; }
    case 'change_status': { const to = text(n.actionValue?.target_status); return to ? and(`Moves to ${statusLabel(to)}`) : 'Moves to (no stage chosen yet)'; }
    default: return humanise(String(n.action));
  }
}

// ───────── The tree ─────────

export interface Entry { node: TreeNode; parentId: string | null }

/** Every step, parents before their children. */
export function flatten(nodes: TreeNode[] | null | undefined, parentId: string | null = null, out: Entry[] = []): Entry[] {
  for (const node of nodes ?? []) { out.push({ node, parentId }); flatten(node.children, node.id, out); }
  return out;
}
export const findEntry = (nodes: TreeNode[] | undefined, id: string) => flatten(nodes).find((e) => e.node.id === id);
export const idsUnder = (node: TreeNode): string[] => flatten(node.children).map((e) => e.node.id);

/** The children of one step (or the first steps), in the order they are sorted: sortOrder, ties as the API listed them. */
export function siblingsOf(nodes: TreeNode[] | undefined, parentId: string | null): TreeNode[] {
  const own = parentId === null ? nodes ?? [] : findEntry(nodes, parentId)?.node.children ?? [];
  return own.map((n, i) => [n, i] as const).sort((a, b) => (a[0].sortOrder ?? 0) - (b[0].sortOrder ?? 0) || a[1] - b[1]).map(([n]) => n);
}

export const mapNodes = (nodes: TreeNode[], fn: (n: TreeNode) => TreeNode): TreeNode[] =>
  nodes.map((n) => { const next = fn(n); return next.children?.length ? { ...next, children: mapNodes(next.children, fn) } : next; });

export interface Point { x: number; y: number }
export const withPositions = (tree: DecisionTree, at: Map<string, Point>): DecisionTree =>
  ({ ...tree, nodes: mapNodes(tree.nodes ?? [], (n) => { const p = at.get(n.id); return p ? { ...n, positionX: p.x, positionY: p.y } : n; }) });

// ───────── Positions ─────────

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 88;
/** Side by side: one card and a 48px gap. */
export const STEP_X = 268;
/** From a step to the step under it. */
export const STEP_Y = 136;
export const START_WIDTH = 320;
const START_LIFT = 124;

export const positionOf = (n: TreeNode): Point | null =>
  (typeof n.positionX === 'number' && typeof n.positionY === 'number' ? { x: n.positionX, y: n.positionY } : null);

/** The Start pill sits centred above the first steps. */
export function startPosition(roots: TreeNode[], at: (n: TreeNode) => Point): Point {
  if (roots.length === 0) return { x: 0, y: 0 };
  const xs = roots.map((r) => at(r).x);
  return { x: (Math.min(...xs) + Math.max(...xs) + NODE_WIDTH - START_WIDTH) / 2, y: Math.min(...roots.map((r) => at(r).y)) - START_LIFT };
}

/** dagre, top to bottom, with the same spacing new steps use. */
export function tidyLayout(nodes: TreeNode[]): Map<string, Point> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'TB', nodesep: STEP_X - NODE_WIDTH, ranksep: STEP_Y - NODE_HEIGHT });
  g.setDefaultEdgeLabel(() => ({}));
  const all: Entry[] = [];
  const walk = (parentId: string | null) => { for (const node of siblingsOf(nodes, parentId)) { all.push({ node, parentId }); walk(node.id); } };
  walk(null);
  g.setNode('__start__', { width: NODE_WIDTH, height: NODE_HEIGHT });
  for (const { node, parentId } of all) {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
    g.setEdge(parentId ?? '__start__', node.id);
  }
  // Without this, dagre reorders siblings (often back to front). In a tree the listed order has no crossing lines to begin with.
  dagre.layout(g, { disableOptimalOrderHeuristic: true } as Parameters<typeof dagre.layout>[1]);
  return new Map(all.map(({ node }) => { const p = g.node(node.id); return [node.id, { x: Math.round(p.x - NODE_WIDTH / 2), y: Math.round(p.y - NODE_HEIGHT / 2) }]; }));
}

/**
 * Where a step goes under `parentId` (null: a first step) without moving anything: to the right of its last sibling, one level
 * under its parent, and further right while that spot already holds a card.
 */
export function newNodePosition(nodes: TreeNode[], parentId: string | null, at: Map<string, Point> = positionsOf(nodes), ignore: Set<string> = new Set()): Point {
  const kids = siblingsOf(nodes, parentId).filter((k) => !ignore.has(k.id)).flatMap((k) => (at.has(k.id) ? [at.get(k.id)!] : []));
  const parent = parentId ? at.get(parentId) : undefined;
  const last = kids.length ? kids.reduce((a, b) => (b.x > a.x ? b : a)) : undefined;
  let y: number, x: number;
  if (parent) { x = last ? last.x + STEP_X : parent.x; y = parent.y + STEP_Y; }
  else if (last) { x = last.x + STEP_X; y = last.y; }
  else { x = 0; y = STEP_Y; }
  const taken = [...at.entries()].filter(([id]) => !ignore.has(id)).map(([, p]) => p);
  while (taken.some((p) => Math.abs(p.x - x) < NODE_WIDTH + 8 && Math.abs(p.y - y) < NODE_HEIGHT + 8)) x += STEP_X;
  return { x, y };
}

export const positionsOf = (nodes: TreeNode[] | undefined): Map<string, Point> =>
  new Map(flatten(nodes).flatMap(({ node }) => { const p = positionOf(node); return p ? [[node.id, p] as const] : []; }));

/**
 * Positions for the steps that have none: none at all → the whole tree is laid out once; only some (after an import) → just those
 * are placed, each under its parent, and every saved position stays.
 */
export function missingPositions(nodes: TreeNode[] | undefined): Map<string, Point> {
  const all = flatten(nodes);
  const at = positionsOf(nodes);
  const missing = all.filter(({ node }) => !at.has(node.id));
  if (missing.length === 0) return new Map();
  if (at.size === 0) return tidyLayout(nodes!);
  const placed = new Map<string, Point>();
  for (const { node, parentId } of missing) {
    const p = newNodePosition(nodes!, parentId, at, new Set([node.id]));
    at.set(node.id, p);
    placed.set(node.id, p);
  }
  return placed;
}

// ───────── Sibling order and moving ─────────

export interface NodePatch { id: string; sortOrder?: number; parentId?: string; positionX?: number; positionY?: number }

const shifted = (node: TreeNode, dx: number, dy: number, at: Map<string, Point>): [string, Point][] =>
  [node.id, ...idsUnder(node)].flatMap((id) => { const p = at.get(id); return p ? [[id, { x: p.x + dx, y: p.y + dy }] as [string, Point]] : []; });

function merge(patches: Map<string, NodePatch>, id: string, more: Partial<NodePatch>) {
  patches.set(id, { ...(patches.get(id) ?? { id }), ...more });
}

/** Move left or right among its siblings: the order is renumbered and the two branches swap places. null = already at that end. */
export function reorderPatches(nodes: TreeNode[], id: string, dir: -1 | 1): NodePatch[] | null {
  const entry = findEntry(nodes, id);
  if (!entry) return null;
  const sibs = siblingsOf(nodes, entry.parentId);
  const i = sibs.findIndex((s) => s.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= sibs.length) return null;
  const order = [...sibs];
  [order[i], order[j]] = [order[j]!, order[i]!];
  const patches = new Map<string, NodePatch>();
  order.forEach((n, k) => { if (n.sortOrder !== k) merge(patches, n.id, { sortOrder: k }); });
  const at = positionsOf(nodes), a = at.get(sibs[i]!.id), b = at.get(sibs[j]!.id);
  if (a && b) {
    for (const [nid, p] of [...shifted(sibs[i]!, b.x - a.x, 0, at), ...shifted(sibs[j]!, a.x - b.x, 0, at)]) merge(patches, nid, { positionX: p.x, positionY: p.y });
  }
  return [...patches.values()];
}

/** The steps this one may move under: any other step except itself, the ones under it, and the parent it already has. */
export function moveTargets(nodes: TreeNode[], id: string): TreeNode[] {
  const entry = findEntry(nodes, id);
  if (!entry) return [];
  const no = new Set([id, ...idsUnder(entry.node), entry.parentId ?? '']);
  return flatten(nodes).map((e) => e.node).filter((n) => !no.has(n.id));
}

/** Move a step (and everything under it) under another: last among its new siblings, its branch moved with it. */
export function moveUnderPatches(nodes: TreeNode[], id: string, parentId: string): NodePatch[] | null {
  const entry = findEntry(nodes, id);
  if (!entry || !moveTargets(nodes, id).some((t) => t.id === parentId)) return null;
  const at = positionsOf(nodes);
  const moving = new Set([id, ...idsUnder(entry.node)]);
  const spot = newNodePosition(nodes, parentId, at, moving);
  const patches = new Map<string, NodePatch>();
  const kids = siblingsOf(nodes, parentId);
  merge(patches, id, { parentId, sortOrder: kids.length ? Math.max(...kids.map((k) => k.sortOrder ?? 0)) + 1 : 0 });
  const from = at.get(id);
  for (const [nid, p] of from ? shifted(entry.node, spot.x - from.x, spot.y - from.y, at) : [[id, spot] as [string, Point]]) merge(patches, nid, { positionX: p.x, positionY: p.y });
  return [...patches.values()];
}

// ───────── Keywords ─────────

export interface Chip { text: string; /** Suggested by AI and not yet typed by hand. */ ai: boolean }

/** Typed or pasted text as chips: lower case, split on commas and lines. A repeat isn't added; an AI one typed again becomes theirs. */
export function addKeywords(chips: Chip[], typed: string): { chips: Chip[]; repeats: string[] } {
  const next = [...chips];
  const repeats: string[] = [];
  for (const raw of typed.split(/[\r\n,]+/)) {
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    const i = next.findIndex((c) => c.text.toLowerCase() === t);
    if (i < 0) next.push({ text: t, ai: false });
    else { repeats.push(next[i]!.text); if (next[i]!.ai) next[i] = { text: next[i]!.text, ai: false }; }
  }
  return { chips: next, repeats };
}

/** A new set of suggestions replaces the AI chips only; what was typed by hand stays, and isn't suggested twice. */
export function mergeSuggestions(chips: Chip[], suggested: unknown): Chip[] {
  const mine = chips.filter((c) => !c.ai);
  const seen = new Set(mine.map((c) => c.text.toLowerCase()));
  const fresh: Chip[] = [];
  for (const s of list(suggested)) {
    const t = s.trim().toLowerCase();
    if (t && !seen.has(t)) { seen.add(t); fresh.push({ text: t, ai: true }); }
  }
  return [...mine, ...fresh];
}

/** Suggestions may arrive on their own only while the box is empty or holds nothing but AI chips. */
export const onlyAi = (chips: Chip[]) => chips.every((c) => c.ai);

// ───────── The step form ─────────

export interface StepForm {
  label: string;
  conditionType: ConditionType;
  // Each condition type keeps its own value, so switching away and back loses nothing.
  keywords: Chip[];
  intent: string;
  mood: string;
  stages: string[];
  action: NodeAction;
  message: string;
  link: string;
  target: string;
}

export const newForm = (action: NodeAction = 'reply', conditionType: ConditionType = 'keyword'): StepForm =>
  ({ label: '', conditionType, keywords: [], intent: '', mood: '', stages: [], action, message: '', link: '', target: '' });

export function formFromNode(n: TreeNode): StepForm {
  const v = n.conditionValue ?? {};
  return {
    label: n.label, conditionType: n.conditionType,
    keywords: list(v.keywords).map((t) => ({ text: t, ai: false })), intent: text(v.intent), mood: text(v.sentiment), stages: list(v.statuses),
    // A Book trial step's saved message isn't shown as a field, so it doesn't fill the message box either.
    action: n.action, message: n.action === 'book_trial' ? '' : n.replyTemplate ?? '', link: text(n.actionValue?.url), target: text(n.actionValue?.target_status),
  };
}

export interface StepPayload {
  label: string; conditionType: ConditionType; conditionValue: Record<string, unknown>;
  replyTemplate: string; action: NodeAction; actionValue: Record<string, unknown>;
}

/** What is sent: the condition and the action's settings are built from the current types only. */
export function payloadFrom(f: StepForm, original?: TreeNode): StepPayload {
  const conditionValue: Record<string, unknown> =
    f.conditionType === 'keyword' ? { keywords: f.keywords.map((c) => c.text) }
    : f.conditionType === 'intent' ? { intent: f.intent }
    : f.conditionType === 'sentiment' ? { sentiment: f.mood }
    : f.conditionType === 'lead_status' ? { statuses: f.stages }
    : {};
  const actionValue: Record<string, unknown> =
    f.action === 'send_link' ? { url: f.link.trim() }
    : f.action === 'change_status' ? { target_status: f.target }
    : {};
  // Book trial has no message field: a step that already was one keeps what it had, and no hidden text rides along from elsewhere.
  const replyTemplate = f.action === 'book_trial' ? (original?.action === 'book_trial' ? original.replyTemplate ?? '' : '') : f.message;
  return { label: f.label.trim(), conditionType: f.conditionType, conditionValue, replyTemplate, action: f.action, actionValue };
}

export type FieldKey = 'label' | 'keywords' | 'message' | 'link' | 'target';
export type StepErrors = Partial<Record<FieldKey, string>>;

const isHttps = (u: string) => { try { return new URL(u).protocol === 'https:' && u.toLowerCase().startsWith('https://'); } catch { return false; } };

export function formErrors(f: StepForm): StepErrors {
  const e: StepErrors = {};
  if (!f.label.trim()) e.label = 'Enter a name';
  if (f.action === 'reply' && !f.message.trim()) e.message = 'Write the reply';
  if (f.action === 'send_link' && !isHttps(f.link.trim())) e.link = 'Enter a link starting with https://';
  if (f.action === 'change_status' && !f.target) e.target = 'Choose a stage';
  return e;
}

/** The API's field names → the form's fields. Anything it names that has no field here is returned as `other`. */
export function serverErrors(details: Record<string, string> | undefined): { fields: StepErrors; other: string[] } {
  const fields: StepErrors = {};
  const other: string[] = [];
  const to: Record<string, FieldKey> = {
    label: 'label', name: 'label', replyTemplate: 'message', url: 'link', 'actionValue.url': 'link', target_status: 'target', 'actionValue.target_status': 'target',
    keywords: 'keywords', 'conditionValue.keywords': 'keywords',
  };
  for (const [k, v] of Object.entries(details ?? {})) { const key = to[k]; if (key) fields[key] = v; else other.push(v); }
  return { fields, other };
}

/**
 * Two forms with the same snapshot would save the same step, so there is nothing to lose between them: AI marks don't count, nor
 * does a value left under a condition type or action that isn't the chosen one, nor the order stages were ticked in.
 */
export const formSnapshot = (f: StepForm) => JSON.stringify(payloadFrom({ ...f, stages: [...f.stages].sort() }));

// ───────── A test result ─────────

/** The steps on the matched path (ids the tree knows), the matched one included. */
export function litPath(result: SimulateResult | null, nodes: TreeNode[] | undefined): Set<string> {
  if (!result?.matched) return new Set();
  const known = new Set(flatten(nodes).map((e) => e.node.id));
  return new Set([...(result.traversalPath ?? []), result.nodeId ?? ''].filter((id) => known.has(id)));
}

/** The path as step names; ids the tree doesn't know are left out. */
export function pathLabels(result: SimulateResult, nodes: TreeNode[] | undefined): string[] {
  const byId = new Map(flatten(nodes).map((e) => [e.node.id, e.node.label]));
  return (result.traversalPath ?? []).flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}
