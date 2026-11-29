import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { cache } from 'react';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Campaign, Studio } from '@/lib/types';
import { NewCampaignForm, type NewCampaignStart } from './NewCampaignForm';

/** The business's name, slug, logo and colour. Missing (an error) is allowed: a business user's own session has the same fields. */
const getBusiness = cache(async (studioId: string): Promise<Partial<Studio> | null> => {
  try { return await serverFetch<Studio>(`/api/v1/me/studios/${studioId}`); } catch (e) { unstable_rethrow(e); return null; }
});

async function business(studioId: string) {
  const [me, studio] = await Promise.all([requireSession(), getBusiness(studioId)]);
  const own = me.studioId === studioId ? me.studio : undefined;
  return {
    name: studio?.name || own?.name || 'Your business',
    slug: studio?.slug || own?.slug || '',
  };
}

export async function generateMetadata({ params }: { params: Promise<{ studioId: string }> }): Promise<Metadata> {
  const { studioId } = await params;
  return { title: `New campaign · ${(await business(studioId)).name}` };
}

/** Duplicate: the campaign to copy. One that can't be read (deleted, or another studio's) just leaves the form empty. */
async function startingFrom(studioId: string, id: string): Promise<NewCampaignStart | undefined> {
  try {
    const c = await serverFetch<Campaign>(`/api/v1/studios/${studioId}/campaigns/${encodeURIComponent(id)}`);
    return c.name ? { name: `${c.name} (copy)`, description: c.description ?? '', plans: c.fitnessPlans ?? [] } : undefined;
  } catch (e) {
    unstable_rethrow(e);
    return undefined;
  }
}

// New campaign: a form with a placeholder preview of the public page (the live preview needs the public
// lead-capture page ported to this design first — see NewCampaignForm.tsx).
export default async function NewCampaignPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<{ from?: string | string[] }> }) {
  const { studioId } = await params;
  const { from } = await searchParams;
  const b = await business(studioId);
  const initial = typeof from === 'string' && from ? await startingFrom(studioId, from) : undefined;
  return (
    <NewCampaignForm
      key={initial ? String(from) : 'blank'} initial={initial}
      studioId={studioId} studioSlug={b.slug} businessName={b.name}
    />
  );
}
