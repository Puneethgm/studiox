import { serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import { AiAccessClient, type Business, type Filter } from './AiAccessClient';

export default async function AiAccessPage({ searchParams }: { searchParams: Promise<{ filter?: string; demo?: string }> }) {
  const sp = await searchParams;
  const filter: Filter = sp.filter === 'on' || sp.filter === 'off' ? sp.filter : 'all';
  // Demo mode only: ?demo=scale (352 businesses) or ?demo=empty (none); ignored otherwise.
  const demo = isMockMode() && (sp.demo === 'scale' || sp.demo === 'empty') ? sp.demo : '';

  // A failed load throws to this section's error boundary ("Try again"); a reply without a list counts as a failure too.
  const res = await serverFetch<{ studios?: Studio[] }>(`/api/v1/admin/studios${demo ? `?demo=${demo}` : ''}`);
  if (!Array.isArray(res.studios)) throw new Error('The businesses list came back empty.');

  // Only what the table shows goes to the browser (a business record can carry a whole knowledge base).
  const businesses: Business[] = res.studios.map((s) => ({
    id: s.id, name: s.name, slug: s.slug, logoUrl: s.logoUrl || '', open: s.active, plan: s.subscriptionTier || '', aiOn: s.aiAccessEnabled !== false,
  }));
  return <AiAccessClient businesses={businesses} filter={filter} demo={demo} />;
}
