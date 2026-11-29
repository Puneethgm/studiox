import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthShell } from '@/components/site/AuthShell';
import { ConfirmDeleteForm, ConfirmSkeleton } from './ConfirmDeleteForm';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Delete account · ${PRODUCT.name}` };

export default function ConfirmDeletePage() {
  return (
    <AuthShell>
      <Suspense fallback={<ConfirmSkeleton />}>
        <ConfirmDeleteForm />
      </Suspense>
    </AuthShell>
  );
}
