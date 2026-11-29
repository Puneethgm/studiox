import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { NewBusinessClient } from './NewBusinessClient';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `New business · ${PRODUCT.name} admin` };

// Only super admins create businesses. Everyone else goes back to their own business (or the role default).
export default async function NewBusinessPage() {
  const me = await requireSession();
  if (me.role !== 'super_admin') redirect(me.studioId ? `/admin/studios/${me.studioId}` : '/admin');
  return <NewBusinessClient />;
}
