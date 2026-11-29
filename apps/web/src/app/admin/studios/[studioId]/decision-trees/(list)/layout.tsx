import type { ReactNode } from 'react';
import { DecisionTreesTabs } from './DecisionTreesTabs';

// The Trees and Follow-ups pages share the tabs, so they stay put while a tab's page loads. The tree editor ([treeId], screen 29)
// sits outside this route group: it has its own page and none of this.
export default async function DecisionTreesLayout({ children, params }: { children: ReactNode; params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  return (
    <div className="space-y-5 pb-4">
      <div className="pt-5"><DecisionTreesTabs studioId={studioId} /></div>
      {children}
    </div>
  );
}
