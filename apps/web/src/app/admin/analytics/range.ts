// Analytics' own URL helpers; the range logic is shared (src/lib/dateRange.ts).
import { rangeHref, type Range, type RangeParams } from '@/lib/dateRange';

export * from '@/lib/dateRange';
export interface SearchParams extends RangeParams { studioId?: string }

/** /admin/analytics with the range kept, and optionally one business. */
export const analyticsHref = (range: Range, studioId?: string) => rangeHref(range, '/admin/analytics', { studioId });
