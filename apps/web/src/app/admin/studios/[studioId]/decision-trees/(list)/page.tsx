import { serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { DecisionTree } from '@/lib/types';
import { TreesView } from './TreesView';

// The Trees tab. Staff without the `decision-trees` permission never get here: the shell shows NoAccess instead of the page (spec 37),
// and a 403 from the API shows it too (error.tsx). A list that fails to load throws to error.tsx ("Try again"), never an empty list.
// Demo only: ?demo=error fails the page.
export default async function DecisionTreesPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const path = `/api/v1/studios/${studioId}/decision-trees`;
  if (isMockMode() && (await searchParams).demo === 'error') throw new Error(`API ${path}: 500`);
  const resp = await serverFetch<{ trees?: DecisionTree[] | null }>(path);
  return <TreesView studioId={studioId} trees={Array.isArray(resp?.trees) ? resp.trees : []} />;
}
