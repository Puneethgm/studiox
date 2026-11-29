import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthShell } from '@/components/site/AuthShell';
import { AuthCardSkeleton } from '@/components/site/AuthCardParts';
import { ResetPasswordForm } from './ResetPasswordForm';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Set a new password · ${PRODUCT.name}`, robots: 'noindex' };

export default function ResetPasswordPage() {
  return (
    <AuthShell>
      <Suspense fallback={<AuthCardSkeleton />}>
        <ResetPasswordForm />
      </Suspense>
    </AuthShell>
  );
}
