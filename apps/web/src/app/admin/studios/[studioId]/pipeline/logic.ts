// The Pipeline's pure rules: the board with changes that are still saving laid over what the server last said, the summary line,
// and the small facts a card shows. No React here, so logic.check.ts can run it.
import type { ColdLead, Lead, LeadStatus } from '@/lib/types';

/** The four working stages are columns; Paused and Dropped are rails until opened. This is also the order of every "Move to" list. */
export const WORKING: LeadStatus[] = ['new', 'contacted', 'trial_booked', 'member'];
export const RAILS: LeadStatus[] = ['paused', 'dropped'];
export const STAGES: LeadStatus[] = [...WORKING, ...RAILS];

/** The "Move to" dots: the shared lead-status colours (admin/leads/data STATUS_PILL). */
export const STAGE_DOT: Record<LeadStatus, string> = {
  new: 'bg-site-sky', contacted: 'bg-site-ink/20', trial_booked: 'bg-site-butter', member: 'bg-site-mint',
  paused: 'bg-white ring-1 ring-inset ring-site-ink/40', dropped: 'bg-site-ink/20',
};

/**
 * The re-engage message when nothing is saved. `{{lead_first_name}}` is the syntax the product documents for the backend
 * (today's dialog and its hint); the repo has no backend to confirm what the endpoint substitutes.
 */
export const REENGAGE_FALLBACK = 'Hi {{lead_first_name}}, it’s been a while! Is there anything we can help you with?';

export interface Board {
  /** The cards shown per stage (the first page, newest first). */
  columns: Record<LeadStatus, Lead[]>;
  /** Per stage, for the current search: what the column header says. */
  totals: Record<LeadStatus, number>;
  /** Per stage with no search: the summary line. */
  stats: Record<LeadStatus, number>;
  total: number;
}

/** A change the board shows before the server's list does. `saved` = the request succeeded, we're waiting for the list to catch up. */
export type Op =
  | { kind: 'move'; lead: Lead; to: LeadStatus; saved?: number }
  | { kind: 'add'; lead: Lead; saved?: number }
  | { kind: 'delete'; lead: Lead; saved?: number };

/** How long a saved change may wait for a matching list before the server wins (a card past a column's cap never "arrives"). */
export const OP_GRACE_MS = 20_000;

const has = (list: Lead[] | undefined, id: string) => !!list?.some((l) => l.id === id);
/** The stage whose list holds this card, if any list does. */
const stageOf = (columns: Board['columns'], id: string) => STAGES.find((s) => has(columns[s], id));

/** Does the server's list already show this change? */
export function reflected(server: Board, op: Op): boolean {
  const at = stageOf(server.columns, op.lead.id);
  if (op.kind === 'move') return at === undefined || at === op.to;
  return op.kind === 'add' ? at !== undefined : at === undefined;
}

/** The changes still worth laying over this server list: anything saving, plus saved ones it doesn't show yet (for a while). */
export function pendingOps(server: Board, ops: Op[], now: number): Op[] {
  const waiting = (op: Op) => op.saved === undefined || (!reflected(server, op) && now - op.saved < OP_GRACE_MS);
  // A card added and then moved before the list has it at all: its move has to wait with it.
  const adding = new Set(ops.filter((op) => op.kind === 'add' && waiting(op)).map((op) => op.lead.id));
  return ops.filter((op) => waiting(op) || (op.kind === 'move' && adding.has(op.lead.id) && now - op.saved! < OP_GRACE_MS));
}

export const matches = (lead: Pick<Lead, 'name' | 'email' | 'phone'>, search: string) => {
  const q = search.trim().toLowerCase();
  return !q || [lead.name, lead.email, lead.phone].some((v) => v?.toLowerCase().includes(q));
};

/**
 * The server's board with the pending changes applied: cards moved to the top of their new column, and every count moved with
 * them. Each change starts from where the card is by then, so a card the list already shows in place is never counted twice.
 */
export function applyOps(server: Board, ops: Op[], search = ''): Board {
  const columns = Object.fromEntries(STAGES.map((s) => [s, [...(server.columns[s] ?? [])]])) as Board['columns'];
  const totals = { ...server.totals }, stats = { ...server.stats };
  let total = server.total;
  const bump = (m: Record<LeadStatus, number>, s: LeadStatus, by: number) => { m[s] = Math.max(0, (m[s] ?? 0) + by); };
  const take = (s: LeadStatus, id: string) => {
    const card = columns[s].find((l) => l.id === id)!;
    columns[s] = columns[s].filter((l) => l !== card);
    bump(totals, s, -1); bump(stats, s, -1);
    return card;
  };
  const put = (card: Lead) => { columns[card.status].unshift(card); bump(totals, card.status, 1); bump(stats, card.status, 1); };
  for (const op of ops) {
    const at = stageOf(columns, op.lead.id);
    if (op.kind === 'move') {
      if (at !== undefined && at !== op.to) put({ ...take(at, op.lead.id), status: op.to });
    } else if (op.kind === 'add') {
      // A lead the search hides can't be told from one the list hasn't got yet, so the next read counts it.
      if (at === undefined && matches(op.lead, search)) { put(op.lead); total += 1; }
    } else if (at !== undefined) {
      take(at, op.lead.id);
      total = Math.max(0, total - 1);
    }
  }
  return { columns, totals, stats, total };
}

/** "73 leads · 54 active · 18% became members", or while searching "{n} leads match “q”". */
export function summaryLine(board: Board, search: string): string {
  const n = (v: number) => v.toLocaleString('en-US');
  if (search.trim()) {
    const found = STAGES.reduce((sum, s) => sum + (board.totals[s] ?? 0), 0);
    return `${n(found)} ${found === 1 ? 'lead matches' : 'leads match'} “${search.trim()}”`;
  }
  const active = (['new', 'contacted', 'trial_booked', 'paused'] as LeadStatus[]).reduce((sum, s) => sum + (board.stats[s] ?? 0), 0);
  const pct = board.total > 0 ? Math.round(((board.stats.member ?? 0) / board.total) * 100) : 0;
  return `${n(board.total)} ${board.total === 1 ? 'lead' : 'leads'} · ${n(active)} active · ${pct}% became members`;
}

/** Leads page for a stage, keeping the board's search. */
export const leadsHref = (studioId: string, status: LeadStatus, search: string) =>
  `/admin/studios/${studioId}/leads?${new URLSearchParams({ statuses: status, ...(search.trim() ? { search: search.trim() } : {}) })}`;

export const cardName = (l: Pick<Lead, 'name' | 'phone'>) => l.name?.trim() || l.phone?.trim() || 'Unknown contact';
/** "Marta" → "M", "Marta Rossi" → "MR". */
export const ownerInitials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]?.toUpperCase() ?? '').join('');
export const firstNote = (notes: string | undefined) => notes?.split('\n').map((x) => x.trim()).find(Boolean) ?? '';

export interface CardFlag { key: 'hot' | 'person' | 'reminder'; label: string; tip: string }
/** Hot lead, Needs a person, and a reminder that is due (not one still ahead). `when` formats the reminder's date. */
export function cardFlags(l: Pick<Lead, 'hotLead' | 'needsManualFollowup' | 'reminderAt'>, when: (iso: string) => string, now = Date.now()): CardFlag[] {
  const out: CardFlag[] = [];
  if (l.hotLead) out.push({ key: 'hot', label: 'Hot lead', tip: 'Hot lead' });
  if (l.needsManualFollowup) out.push({ key: 'person', label: 'Needs a person', tip: 'Needs a person' });
  const at = l.reminderAt ? Date.parse(l.reminderAt) : NaN;
  if (!Number.isNaN(at) && at <= now) out.push({ key: 'reminder', label: 'Reminder due', tip: `Reminder due ${when(l.reminderAt!)}` });
  return out;
}

export const coldName = (c: Pick<ColdLead, 'name' | 'phone'>) => c.name?.trim() || c.phone?.trim() || 'Unknown contact';
/** The cold list has no email, so the board's search matches it by name and phone only. */
export const coldMatches = (c: Pick<ColdLead, 'name' | 'phone'>, search: string) => {
  const q = search.trim().toLowerCase();
  return !q || [c.name, c.phone].some((v) => v?.toLowerCase().includes(q));
};

/** "李明, Nguyễn Thị Hương and 1 more" */
export function namesLine(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

export const bulkMessage = (moved: number, failed: number, stage: string) =>
  failed === 0 ? `Moved ${moved} ${moved === 1 ? 'lead' : 'leads'} to ${stage}` : `Moved ${moved} of ${moved + failed}. ${failed} failed.`;
