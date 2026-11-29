import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthShell } from '@/components/site/AuthShell';
import { AuthCardSkeleton } from '@/components/site/AuthCardParts';
import { OnboardingForm } from './OnboardingForm';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Set up your workspace · ${PRODUCT.name}`, robots: 'noindex' };

export default function OnboardingPage() {
  return (
    <AuthShell>
      <Suspense fallback={<AuthCardSkeleton />}>
        <OnboardingForm />
      </Suspense>
    </AuthShell>
  );
}
