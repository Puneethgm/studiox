// Shapes of the LLM monitor's data (GET /api/v1/admin/llm-stats, /ai-providers/alerts, /ai-providers/alert-thresholds).

export interface LLMStat {
  provider: string;
  model: string;
  count: number;
  successCount: number;
  avgLatencyMs: number;
  tokensIn: number;
  tokensOut: number;
  /**
   * Real cost from the gateway's provider rate catalog. By the API's own convention it is 0 for rows logged before
   * cost tracking, or for a model the catalog doesn't price: those rows are "unpriced" here (we hold no price table).
   */
  costUsd?: number | null;
  /** Optional: set by an API that marks a row's cost as estimated. The current API doesn't send it. */
  costEstimated?: boolean;
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
}

export interface LLMStudioStat {
  studioId: string | null;
  studioName: string;
  provider: string;
  model: string;
  count: number;
  successCount: number;
  avgLatencyMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd?: number | null;
  costEstimated?: boolean;
}

export interface LLMStats { stats: LLMStat[]; studioStats: LLMStudioStat[] }

export interface AIAlert {
  id: string;
  kind: 'provider_failure_rate' | 'daily_spend' | string;
  detail?: { provider?: string; failureRatePct?: number; spendUsd?: number; budgetUsd?: number };
  studioId?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface AIAlertThresholds {
  failureRatePct?: number;
  failureRateWindowMinutes?: number;
  dailySpendBudgetUsd?: number;
}
