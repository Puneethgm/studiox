import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, unstable_rethrow } from 'next/navigation';
import { cache } from 'react';
import { NoAccess } from '@/components/ui/NoAccess';
import { requireSession, serverFetch } from '@/lib/auth';
import { landingHref, lockoutFor } from '@/lib/businessNav';
import type { DecisionTree, Me, Studio } from '@/lib/types';
import { TreeEditor } from './TreeEditor';

type Params = { params: Promise<{ studioId: string; treeId: string }> };

// Staff need the permission; a staff member whose `permissions` is null keeps everything (spec 37).
const allowed = (me: Me) => me.role !== 'studio_staff' || !me.permissions || me.permissions.includes('decision-trees');

/** null: no such tree. */
const getTree = cache(async (studioId: string, treeId: string): Promise<DecisionTree | null> => {
  try {
    return await serverFetch<DecisionTree>(`/api/v1/studios/${studioId}/decision-trees/${encodeURIComponent(treeId)}`);
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof Error && /: 404$/.test(e.message)) return null;
    throw e;
  }
});

// The tab reads "{tree name} · {Business}".
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { studioId, treeId } = await params;
  const me = await requireSession();
  const path = ((await headers()).get('x-pathname') ?? '').split('?')[0]!;
  if (lockoutFor(me, path) || !allowed(me)) return {}; // the layout's title stands
  const [tree, business] = await Promise.all([
    getTree(studioId, treeId),
    me.studioId === studioId && me.studio ? me.studio.name : serverFetch<Studio>(`/api/v1/me/studios/${studioId}`).then((s) => s.name).catch(() => ''),
  ]);
  return { title: [tree ? tree.name : 'Tree not found', business].filter(Boolean).join(' · ') };
}

export default async function TreeEditorPage({ params }: Params) {
  const { studioId, treeId } = await params;
  const me = await requireSession();
  // The shell checks too; the API enforces it.
  if (!allowed(me)) return <NoAccess section="Decision trees" homeHref={landingHref(me) ?? undefined} />;
  const tree = await getTree(studioId, treeId);
  if (!tree) notFound();
  return <TreeEditor key={tree.id} studioId={studioId} initialTree={tree} superAdmin={me.role === 'super_admin'} />;
}
