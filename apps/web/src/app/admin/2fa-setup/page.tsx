import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth';
import { sanitizeNextPath } from '@/lib/sessionGuard';
import TwoFactorSetup from './TwoFactorSetup';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Set up two-factor authentication · ${PRODUCT.name}`, robots: 'noindex' };

// Mandatory enrolment screen. It renders outside the admin shell (see AppShell), in the same split layout as /login.
// Where "Continue" goes: the page the user was trying to reach (?next=, internal paths only), else their role's home.
export default async function TwoFactorSetupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const me = await requireSession();
  const { next } = await searchParams;
  const home = me.studioId ? `/admin/studios/${me.studioId}` : '/admin/studios';
  return <TwoFactorSetup email={me.email} next={sanitizeNextPath(next) ?? home} />;
}
