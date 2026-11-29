// Pure selectors for the eval report. Everything the page shows (strip, tabs, stat blocks, sentence, rows) derives
// from `gradeStatus`, so the numbers can never disagree with each other. Self-check: grades.check.ts.
import type { Grade } from './types';

/**
 * Top of the judge's scale. UNVERIFIED: the backend eval code isn't in this repo, and the API doesn't send the scale.
 * The demo data and the page copy assume 1-5; change it here if the backend turns out to use something else.
 */
export const JUDGE_MAX = 5;

export type Status = 'error' | 'failed' | 'passed';
export type View = 'needs' | 'all' | 'passed';
export type SortKey = 'needs' | 'score' | 'name';

/** The one rule: an error wins, then the code checks decide. (The judge score never changes pass/fail.) */
export const gradeStatus = (g: Grade): Status => (g.err ? 'error' : g.codeCheck.passed ? 'passed' : 'failed');

export const STATUS_LABEL: Record<Status, string> = { error: 'Error', failed: 'Failed', passed: 'Passed' };

export interface Counts { passed: number; failed: number; errors: number; total: number; needsLook: number }

export function countGrades(grades: Grade[]): Counts {
  let passed = 0, failed = 0, errors = 0;
  for (const g of grades) {
    const s = gradeStatus(g);
    if (s === 'passed') passed++; else if (s === 'failed') failed++; else errors++;
  }
  return { passed, failed, errors, total: grades.length, needsLook: failed + errors };
}

/** Mean judge score over the cases the judge actually ran on; `avg` is null when none were judged. */
export function avgJudge(grades: Grade[]): { avg: number | null; judged: number } {
  const scores = grades.filter((g) => g.judgeRan).map((g) => g.judge.score);
  return { avg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null, judged: scores.length };
}

/** How many judged cases landed on each score 1..JUDGE_MAX (index 0 = score 1). Scores are rounded and clamped. */
export function scoreSpread(grades: Grade[]): number[] {
  const out = Array.from({ length: JUDGE_MAX }, () => 0);
  for (const g of grades) {
    if (!g.judgeRan) continue;
    const s = Math.min(JUDGE_MAX, Math.max(1, Math.round(g.judge.score)));
    out[s - 1]!++;
  }
  return out;
}

/** "2" for whole scores, "3.5" otherwise. */
export const formatScore = (score: number) => (Number.isInteger(score) ? String(score) : score.toFixed(1));

/** Display only: capitalise the first letter, keep the API text otherwise. */
export const sentenceCase = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const RANK: Record<Status, number> = { error: 0, failed: 1, passed: 2 };
const scoreOf = (g: Grade) => (g.judgeRan ? g.judge.score : Infinity); // unjudged cases sort last

export function sortGrades(grades: Grade[], key: SortKey): Grade[] {
  const byName = (a: Grade, b: Grade) => a.caseId.localeCompare(b.caseId);
  const cmp: Record<SortKey, (a: Grade, b: Grade) => number> = {
    needs: (a, b) => RANK[gradeStatus(a)] - RANK[gradeStatus(b)] || scoreOf(a) - scoreOf(b) || byName(a, b),
    score: (a, b) => scoreOf(a) - scoreOf(b) || byName(a, b),
    name: byName,
  };
  return [...grades].sort(cmp[key]);
}

/** Tab filter + case-insensitive search on the case id. */
export function filterGrades(grades: Grade[], view: View, query: string): Grade[] {
  const q = query.trim().toLowerCase();
  return grades.filter((g) => {
    const s = gradeStatus(g);
    if (view === 'needs' && s === 'passed') return false;
    if (view === 'passed' && s !== 'passed') return false;
    return !q || g.caseId.toLowerCase().includes(q);
  });
}

/** A row can expand only when there is something to show: code-check notes or the judge's note. */
export const hasDetail = (g: Grade) => (g.codeCheck.notes?.length ?? 0) > 0 || (g.judgeRan && g.judge.notes.trim() !== '');

/** Needs-a-look tab by default when anything needs a look, otherwise All. */
export const defaultView = (grades: Grade[]): View => (countGrades(grades).needsLook > 0 ? 'needs' : 'all');

export const parseView = (v: string | undefined): View | undefined => (v === 'needs' || v === 'all' || v === 'passed' ? v : undefined);
export const parseSort = (v: string | undefined): SortKey => (v === 'score' || v === 'name' ? v : 'needs');
