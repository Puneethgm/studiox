import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth';
import SessionsClient from './SessionsClient';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Active sessions · ${PRODUCT.name} admin` };

export default async function ActiveSessionsPage() {
  const me = await requireSession();
  return <SessionsClient email={me.email} />;
}
