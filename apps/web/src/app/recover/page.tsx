import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthShell } from '@/components/site/AuthShell';
import { AuthCardSkeleton } from '@/components/site/AuthCardParts';
import { RecoverForm } from './RecoverForm';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Recover your data · ${PRODUCT.name}`, robots: 'noindex' };

export default function RecoverPage() {
  return (
    <AuthShell>
      <Suspense fallback={<AuthCardSkeleton />}>
        <RecoverForm />
      </Suspense>
    </AuthShell>
  );
}
