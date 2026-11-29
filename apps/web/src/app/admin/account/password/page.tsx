import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth';
import { PasswordForm } from './PasswordForm';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Your password · ${PRODUCT.name} admin` };

// Every signed-in role, with no permission check: each person changes their own password.
export default async function PasswordPage() {
  const me = await requireSession();
  return <PasswordForm email={me.email} />;
}
