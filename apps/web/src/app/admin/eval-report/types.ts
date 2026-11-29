// Shape of GET /api/v1/admin/eval-report (404 = no report yet). Nothing else is in the API: no run date, model,
// split, input message, reply or history (see the spec's "backend gaps").
export interface CodeCheckResult {
  passed: boolean;
  notes: string[] | null;
}

export interface JudgeResult {
  score: number;
  notes: string;
}

export interface Grade {
  caseId: string;
  codeCheck: CodeCheckResult;
  judge: JudgeResult;
  judgeRan: boolean;
  err?: string;
}

export interface EvalReport {
  grades: Grade[];
  passCount: number;
  failCount: number;
  errorCount: number;
}
