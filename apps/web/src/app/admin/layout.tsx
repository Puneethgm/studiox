import { cookies, headers } from 'next/headers';
import type { Metadata } from 'next';
import { AppShell } from '@/components/AppShell';
import { requireSession } from '@/lib/auth';
import { LOCKOUT_TITLES, lockoutFor } from '@/lib/businessNav';
import { PRODUCT } from '@/config/InfAIraSocial';

// Browser tab for the lockout screens ("Set your password · 1herosocial"). Studio pages get theirs from studios/[studioId]/layout.tsx.
export async function generateMetadata(): Promise<Metadata> {
  const me = await requireSession();
  const lockout = lockoutFor(me, (await headers()).get('x-pathname') ?? '');
  return lockout ? { title: `${LOCKOUT_TITLES[lockout]} · ${PRODUCT.name}` } : {};
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireSession();
  // Read here so the first paint already has the sidebar at the saved width.
  const saved = (await cookies()).get('sidebar-collapsed')?.value;
  return <AppShell me={me} sidebarCollapsed={saved === undefined ? undefined : saved === 'true'}>{children}</AppShell>;
}
