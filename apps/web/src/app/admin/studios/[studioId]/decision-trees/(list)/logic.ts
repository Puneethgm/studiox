// Pure helpers of the Trees list (no React): the "Used for" chips, the step count, and the row order.
import { LEAD_STATUS_LABELS, type DecisionTree, type LeadStatus, type TreeNode } from '@/lib/types';

/** The lead stage as the app names it everywhere ("Trial booked"); an unknown value is shown readable, never raw ("some_stage" → "Some stage"). */
export function statusLabel(s: string): string {
  if (s in LEAD_STATUS_LABELS) return LEAD_STATUS_LABELS[s as LeadStatus];
  const t = s.replace(/_/g, ' ').trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : '—';
}

export const MAX_CHIPS = 3;

/** No statuses = the tree is for every lead. Otherwise the first three as chips and the rest as "+n". */
export function usedFor(statuses: string[] | null | undefined): { all: boolean; shown: string[]; more: string[] } {
  const labels = (statuses ?? []).map(statusLabel);
  return { all: labels.length === 0, shown: labels.slice(0, MAX_CHIPS), more: labels.slice(MAX_CHIPS) };
}

/**
 * How many steps (nodes) a tree has, children included, each counted once. `null` when the list row has no `nodes` at all, so the
 * page can tell "no steps" (0) from "the API didn't say".
 */
export function countNodes(nodes: TreeNode[] | null | undefined): number | null {
  if (!Array.isArray(nodes)) return null;
  const seen = new Set<string>();
  const walk = (list: TreeNode[]) => list.forEach((n) => { seen.add(n.id); if (Array.isArray(n.children)) walk(n.children); });
  walk(nodes);
  return seen.size;
}

/** The active tree first, then the most recently edited. */
export function sortTrees(trees: DecisionTree[]): DecisionTree[] {
  const t = (x: DecisionTree) => Date.parse(x.updatedAt || x.createdAt) || 0;
  return [...trees].sort((a, b) => Number(!!b.isActive) - Number(!!a.isActive) || t(b) - t(a));
}
