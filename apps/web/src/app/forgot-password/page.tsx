import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthShell } from '@/components/site/AuthShell';
import { AuthCardSkeleton } from '@/components/site/AuthCardParts';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Forgot password · ${PRODUCT.name}`, robots: 'noindex' };

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <Suspense fallback={<AuthCardSkeleton />}>
        <ForgotPasswordForm />
      </Suspense>
    </AuthShell>
  );
}
