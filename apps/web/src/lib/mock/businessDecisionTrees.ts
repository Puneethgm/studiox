// Demo handlers for the business Decision trees list + Follow-ups (screen 28) and the tree editor (screen 29). Return undefined = not
// handled. Everything is kept per business in memory and every write shows in the next read:
//  - GET/POST …/decision-trees; GET/PATCH/DELETE …/decision-trees/:id (an unknown id is a 404). PATCH takes { name, isActive,
//    targetStatuses } and answers with the whole tree. Making a tree active turns the business's other trees to draft ("one tree can be
//    active at a time", the product's own line: whether the real API does that itself is unverified);
//  - POST …/:id/nodes, PATCH/DELETE …/:id/nodes/:nodeId (fields, positions, sortOrder, parentId): each answers with the whole tree;
//  - POST …/suggest-keywords (built from the name), POST …/:id/simulate (a local match: keywords and lead stage, then "Anything else";
//    traversalPath holds step ids), POST …/:id/nodes/import (two sample steps and one skipped row), GET …/import-template and
//    …/:id/export (a small real .xlsx, as { xlsx: base64 });
// To see failures: a tree or step name, a message or an imported file name with the word "fail" answers HTTP 500; a step name with
// "taken" answers a field error; asking for keywords for a name with "no key" says AI isn't set up; a file named "empty…" adds nothing.
// Follow-up steps (GET/PUT …/messaging/followup-steps), per business: Harbour Café has the 3 fixture steps (one linked to a template),
// Fresh Start Bakery none, every other business two plain steps. PUT replaces the list and returns the saved steps (checked: whole
// minutes, 1 or more; a message or a template; text containing the word "fail" answers HTTP 500). The fixtures' own placeholders are
// replaced by the documented {{lead_first_name}} / {{studio_name}}.
// One more switch: GET …/messaging/templates?demo=templates-error fails (the Follow-ups page then says it couldn't load templates).
//
// State lives on globalThis: the pages and Server Actions run on the server, and the editor's demo calls go through a Server Action
// too (decision-trees/[treeId]/demo-actions.ts). mockSeedTrees / mockAddTree let a browser copy follow the server's list.
import { LEAD_STATUSES, type DecisionTree, type FollowupStep, type SimulateResult, type TreeNode } from '../types';
import * as F from './fixtures';
import { xlsxBase64 } from './xlsx';

type State = { trees: Map<string, DecisionTree[]>; steps: Map<string, FollowupStep[]>; seq: number };
const g = globalThis as typeof globalThis & { __decisionTreesMock?: State };
const state = () => (g.__decisionTreesMock ??= { trees: new Map(), steps: new Map(), seq: 0 });

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const known = (id: string) => F.MOCK_STUDIOS.some((s) => s.id === id);
const WORD_FAIL = /\bfail\b/i;

const walk = (list: TreeNode[], fn: (n: TreeNode) => void) => list.forEach((n) => { fn(n); walk(n.children ?? [], fn); });

/** Older sample data wrote { status } where the editor reads { statuses } and { target_status }. */
function fixKeys(n: TreeNode) {
  const c = n.conditionValue as Record<string, unknown>, a = n.actionValue as Record<string, unknown>;
  if (n.conditionType === 'lead_status' && typeof c.status === 'string' && !c.statuses) n.conditionValue = { statuses: [c.status] };
  if (n.action === 'change_status' && typeof a.status === 'string' && !a.target_status) n.actionValue = { target_status: a.status };
}

function treesOf(sid: string): DecisionTree[] {
  const s = state();
  let list = s.trees.get(sid);
  if (!list) {
    const seeded = clone(F.MOCK_DECISION_TREES.filter((t) => t.studioId === sid)) as unknown as DecisionTree[];
    for (const t of seeded) walk(t.nodes ?? [], fixKeys);
    list = seeded;
    s.trees.set(sid, list);
  }
  return list;
}

function seedSteps(sid: string): FollowupStep[] {
  if (sid === 'studio-6') return [];
  if (sid === 'studio-1') {
    return (clone(F.MOCK_FOLLOWUP_STEPS) as FollowupStep[]).map((st, i) => ({
      ...st,
      messageTemplate: i === 2 ? 'Last nudge from {{studio_name}}: reply any time and we’ll pick it up.' : st.messageTemplate.replace('{{firstName}}', '{{lead_first_name}}'),
    }));
  }
  const mk = (n: number, delayMinutes: number, messageTemplate: string): FollowupStep => ({ id: `fs-${sid}-${n}`, stepOrder: n, delayMinutes, messageTemplate, templateId: null });
  return [
    mk(1, 120, 'Hi {{lead_first_name}}, just checking you saw our last message?'),
    mk(2, 2880, 'Still thinking it over? Reply any time and we’ll help.'),
  ];
}

function stepsOf(sid: string): FollowupStep[] {
  const s = state();
  let list = s.steps.get(sid);
  if (!list) { list = seedSteps(sid); s.steps.set(sid, list); }
  return list;
}

const cleanStatuses = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && (LEAD_STATUSES as string[]).includes(x)) : []);

const notFound = (path: string) => fail(404, `API ${path}: 404`);
const copy = (tree: DecisionTree) => clone(tree);
const touch = (tree: DecisionTree) => { tree.updatedAt = new Date().toISOString(); return copy(tree); };

function trees(m: string, sid: string, id: string | undefined, body: unknown, path: string): unknown {
  const list = treesOf(sid);
  if (!id) {
    if (m === 'GET') return { trees: clone(list) };
    if (m !== 'POST') return undefined;
    const b = (body ?? {}) as { name?: unknown; targetStatuses?: unknown };
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name) throw fail(400, 'Enter a tree name.');
    if (WORD_FAIL.test(name)) throw fail(500, 'The server couldn’t create the tree.');
    const now = new Date().toISOString();
    const tree: DecisionTree = { id: `tree-new-${++state().seq}`, studioId: sid, name, isActive: false, targetStatuses: cleanStatuses(b.targetStatuses), nodes: [], createdAt: now, updatedAt: now };
    list.unshift(tree);
    return clone(tree);
  }
  const tree = list.find((x) => x.id === id);
  if (!tree) throw notFound(path);
  if (m === 'GET') return copy(tree);
  if (m === 'PATCH') {
    const b = (body ?? {}) as { name?: unknown; isActive?: unknown; targetStatuses?: unknown };
    if (typeof b.name === 'string') {
      const name = b.name.trim();
      if (!name) throw Object.assign(fail(400, 'Check the highlighted fields.'), { details: { name: 'Enter a name.' } });
      if (WORD_FAIL.test(name)) throw fail(500, 'The server couldn’t rename the tree.');
      tree.name = name;
    }
    if (typeof b.isActive === 'boolean') {
      if (b.isActive) list.forEach((x) => { x.isActive = false; });
      tree.isActive = b.isActive;
    }
    if (Array.isArray(b.targetStatuses)) tree.targetStatuses = cleanStatuses(b.targetStatuses);
    return touch(tree);
  }
  if (m === 'DELETE') {
    state().trees.set(sid, list.filter((x) => x.id !== id));
    return { ok: true };
  }
  return undefined;
}

/** A step and the list it sits in. */
function locate(list: TreeNode[], id: string): { node: TreeNode; list: TreeNode[]; index: number } | null {
  for (let i = 0; i < list.length; i++) {
    if (list[i]!.id === id) return { node: list[i]!, list, index: i };
    const deeper = locate(list[i]!.children ?? [], id);
    if (deeper) return deeper;
  }
  return null;
}

const FIELDS = ['label', 'conditionType', 'conditionValue', 'replyTemplate', 'action', 'actionValue', 'sortOrder', 'positionX', 'positionY'] as const;

function checkStep(b: Record<string, unknown>) {
  if (!('label' in b)) return; // a position or order change
  const label = String(b.label ?? '').trim();
  if (!label) throw Object.assign(fail(400, 'Check the highlighted fields.'), { details: { label: 'Enter a name.' } });
  if (/\btaken\b/i.test(label)) throw Object.assign(fail(400, 'Check the highlighted fields.'), { details: { label: 'Another step already has this name.' } });
  if (WORD_FAIL.test(label)) throw fail(500, 'The server couldn’t save the step.');
}

function addNode(tree: DecisionTree, b: Record<string, unknown>, path: string): TreeNode {
  checkStep({ label: '', ...b });
  const now = new Date().toISOString();
  const parentId = typeof b.parentId === 'string' && b.parentId ? b.parentId : undefined;
  const parent = parentId ? locate((tree.nodes ??= []), parentId)?.node : undefined;
  if (parentId && !parent) throw notFound(path);
  const node = {
    id: `n-new-${++state().seq}`, treeId: tree.id, parentId, conditionType: 'default', conditionValue: {}, replyTemplate: '', action: 'reply', actionValue: {},
    sortOrder: 0, positionX: null, positionY: null, children: [], createdAt: now, updatedAt: now,
    ...Object.fromEntries(FIELDS.filter((k) => k in b).map((k) => [k, b[k]])),
  } as unknown as TreeNode;
  (parent ? (parent.children ??= []) : (tree.nodes ??= [])).push(node);
  return node;
}

function nodes(m: string, tree: DecisionTree, nodeId: string | undefined, body: unknown, path: string): unknown {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!nodeId) {
    if (m !== 'POST') return undefined;
    addNode(tree, b, path);
    return touch(tree);
  }
  const hit = locate(tree.nodes ?? [], nodeId);
  if (!hit) throw notFound(path);
  if (m === 'DELETE') {
    hit.list.splice(hit.index, 1);
    return touch(tree);
  }
  if (m !== 'PATCH') return undefined;
  checkStep(b);
  if (typeof b.parentId === 'string' && b.parentId !== hit.node.parentId) {
    const to = locate(tree.nodes ?? [], b.parentId)?.node;
    if (!to || to === hit.node || locate(hit.node.children ?? [], b.parentId)) throw fail(400, 'A step can’t move under itself.');
    hit.list.splice(hit.index, 1);
    hit.node.parentId = to.id;
    (to.children ??= []).push(hit.node);
  }
  Object.assign(hit.node, Object.fromEntries(FIELDS.filter((k) => k in b).map((k) => [k, b[k]])), { updatedAt: new Date().toISOString() });
  // A drag or a tidy-up isn't an edit of the tree's rules.
  return Object.keys(b).every((k) => k === 'positionX' || k === 'positionY') ? copy(tree) : touch(tree);
}

const spaced = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const ordered = (list: TreeNode[]) => [...list].sort((a, c) => (a.sortOrder ?? 0) - (c.sortOrder ?? 0));

/** Keywords (whole words) and the lead's stage, then "Anything else"; the match goes as deep as the steps under it keep matching. */
function simulate(tree: DecisionTree, message: string, leadStatus: string | undefined): SimulateResult {
  const none: SimulateResult = { matched: false, traversalPath: [] };
  if (leadStatus && tree.targetStatuses.length && !tree.targetStatuses.includes(leadStatus)) return none;
  const words = spaced(message);
  const fits = (n: TreeNode) => {
    const v = n.conditionValue as { keywords?: string[]; statuses?: string[] };
    if (n.conditionType === 'keyword') return (v.keywords ?? []).some((k) => spaced(k).trim() !== '' && words.includes(spaced(k)));
    return n.conditionType === 'lead_status' && !!leadStatus && (v.statuses ?? []).includes(leadStatus);
  };
  const path: TreeNode[] = [];
  for (let level = ordered(tree.nodes ?? []); level.length;) {
    const next = level.find(fits) ?? level.find((n) => n.conditionType === 'default');
    if (!next) break;
    path.push(next);
    level = ordered(next.children ?? []);
  }
  const hit = path[path.length - 1];
  if (!hit) return none;
  return {
    matched: true, nodeId: hit.id, nodeLabel: hit.label, reply: hit.replyTemplate || undefined, action: hit.action,
    targetStatus: hit.action === 'change_status' ? (hit.actionValue as { target_status?: string }).target_status : undefined,
    traversalPath: path.map((n) => n.id),
  };
}

const SKIP = new Set(['the', 'and', 'for', 'with', 'asked', 'about', 'from', 'that', 'this', 'step', 'request']);
function suggest(label: string): { keywords: string[] } {
  if (/\bno key\b/i.test(label)) throw fail(400, 'no AI key configured');
  if (WORD_FAIL.test(label)) throw fail(500, 'The suggestion service didn’t answer.');
  const words = [...new Set(spaced(label).trim().split(' ').filter((w) => w.length > 2 && !SKIP.has(w)))];
  const more: Record<string, string[]> = { price: ['cost', 'how much'], booking: ['book', 'reservation'], large: ['party'], group: ['people'], catering: ['event', 'menu'], hours: ['open', 'closing'] };
  return { keywords: [...new Set([...words, ...words.flatMap((w) => more[w] ?? [])])].slice(0, 5) };
}

const SHEET_HEAD = ['Label', 'Parent Label', 'Condition', 'Reply', 'Action'];
const TEMPLATE_ROWS = [SHEET_HEAD, ['Opening hours', '', 'keyword: open, hours', 'We’re open 7am to 5pm.', 'reply'], ['Anything else', '', 'default', 'Thanks! We’ll be with you soon.', 'reply']];

function exportRows(tree: DecisionTree): string[][] {
  const rows = [SHEET_HEAD];
  const add = (list: TreeNode[], parent: string) => list.forEach((n) => {
    const v = Object.values(n.conditionValue ?? {}).flat().join(', ');
    rows.push([n.label, parent, v ? `${n.conditionType}: ${v}` : n.conditionType, n.replyTemplate ?? '', n.action]);
    add(n.children ?? [], n.label);
  });
  add(tree.nodes ?? [], '');
  return rows;
}

function importSheet(tree: DecisionTree, body: unknown, path: string): unknown {
  const file = typeof FormData !== 'undefined' && body instanceof FormData ? body.get('file') : null;
  const name = file && typeof file === 'object' ? (file as File).name : '';
  if (!/\.xlsx?$/i.test(name)) throw fail(400, 'Use an .xlsx or .xls file.');
  if (WORD_FAIL.test(name)) throw fail(500, 'The server couldn’t read the file.');
  if (/empty/i.test(name)) return { created: 0, errors: [{ rowNum: 2, label: 'Parking', error: 'The parent step “Visiting” wasn’t found.' }] };
  const sample: [string, string[], string][] = [
    ['Opening hours', ['open', 'hours', 'closing'], 'We’re open Monday to Friday 7am to 5pm, and weekends 8am to 3pm.'],
    ['Parking', ['parking', 'car'], 'There’s free parking behind the building.'],
  ];
  for (const [label, keywords, reply] of sample) addNode(tree, { label, conditionType: 'keyword', conditionValue: { keywords }, replyTemplate: reply, action: 'reply', sortOrder: (tree.nodes ?? []).length }, path);
  tree.updatedAt = new Date().toISOString();
  return { created: sample.length, errors: [{ rowNum: 4, label: 'Pricing', error: 'Condition “price list” isn’t one we know.' }] };
}

/** The editor's routes under /decision-trees. undefined = not one of them. */
function editor(m: string, sid: string, rest: string[], body: unknown, path: string): unknown {
  const [id, a, b, extra] = rest;
  if (id === 'suggest-keywords' && !a) return m === 'POST' ? suggest(String((body as { label?: unknown } | null)?.label ?? '')) : undefined;
  if (id === 'import-template' && !a) return m === 'GET' ? { xlsx: xlsxBase64(TEMPLATE_ROWS) } : undefined;
  if (!a) return trees(m, sid, id, body, path);
  if (extra) return undefined;
  const route = a === 'nodes' || (!b && (a === 'simulate' || a === 'export'));
  if (!route) return undefined;
  const tree = treesOf(sid).find((x) => x.id === id);
  if (!tree) throw notFound(path);
  if (a === 'export') return m === 'GET' ? { xlsx: xlsxBase64(exportRows(tree)) } : undefined;
  if (a === 'simulate') {
    if (m !== 'POST') return undefined;
    const q = (body ?? {}) as { message?: unknown; leadStatus?: unknown };
    const message = String(q.message ?? '');
    if (WORD_FAIL.test(message)) throw fail(500, 'The test couldn’t run.');
    return simulate(tree, message, typeof q.leadStatus === 'string' ? q.leadStatus : undefined);
  }
  if (b === 'import') return m === 'POST' ? importSheet(tree, body, path) : undefined;
  return nodes(m, tree, b, body, path);
}

function followups(m: string, sid: string, body: unknown): unknown {
  if (m === 'GET') return { steps: clone(stepsOf(sid)) };
  if (m !== 'PUT') return undefined;
  const raw = (body as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(raw)) throw fail(400, 'Send the follow-up steps as a list.');
  const saved = raw.map((r, i): FollowupStep => {
    const s = (r ?? {}) as { delayMinutes?: unknown; messageTemplate?: unknown; templateId?: unknown };
    if (typeof s.delayMinutes !== 'number' || !Number.isInteger(s.delayMinutes) || s.delayMinutes < 1) throw fail(400, 'Each wait must be a whole number of minutes, 1 or more.');
    const text = typeof s.messageTemplate === 'string' ? s.messageTemplate : '';
    const templateId = typeof s.templateId === 'string' && s.templateId ? s.templateId : null;
    if (!templateId && !text.trim()) throw fail(400, 'Every step needs a message or a template.');
    if (WORD_FAIL.test(text)) throw fail(500, 'The server couldn’t save the follow-ups.');
    return { id: `fs-${sid}-${++state().seq}`, stepOrder: i + 1, delayMinutes: s.delayMinutes, messageTemplate: text, templateId };
  });
  state().steps.set(sid, saved);
  return { steps: clone(saved) };
}

export function mockDecisionTrees(method: string, path: string, q: URLSearchParams, body: unknown): unknown {
  const m = method.toUpperCase();
  const t = path.match(/^\/api\/v1\/studios\/([^/]+)\/decision-trees(?:\/(.+))?$/);
  if (t && known(t[1]!)) return editor(m, t[1]!, t[2]?.split('/') ?? [], body, path);
  const f = path.match(/^\/api\/v1\/studios\/([^/]+)\/messaging\/followup-steps$/);
  if (f && known(f[1]!)) return followups(m, f[1]!, body);
  if (m === 'GET' && q.get('demo') === 'templates-error' && /\/messaging\/templates$/.test(path)) throw fail(500, 'Couldn’t load the templates.');
  return undefined;
}

/** Browser only: make this copy's list the server's, so the editor's own api() calls (screen 29) find the trees the list shows. */
export function mockSeedTrees(studioId: string, rows: DecisionTree[]): void {
  if (known(studioId)) state().trees.set(studioId, clone(rows));
}

/** Browser only: a tree the server just created (the list re-seeds from the server on its next render). */
export function mockAddTree(studioId: string, tree: DecisionTree): void {
  if (!known(studioId)) return;
  const list = treesOf(studioId);
  if (!list.some((x) => x.id === tree.id)) list.unshift(clone(tree));
}
