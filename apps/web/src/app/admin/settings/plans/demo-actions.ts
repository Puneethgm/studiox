'use server';

import { revalidatePath } from 'next/cache';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';

/**
 * Demo mode only. The browser's demo data is wiped by a reload, so a demo save has to reach the server's copy, which is
 * what the page reads. Real saves go straight to the API from the browser (see PlansClient).
 */
export async function saveDemoPlans(plans: unknown[]): Promise<void> {
  if (!isMockMode()) throw new Error('Demo mode only');
  mockFetch('PUT', '/api/v1/me/studios/global/plans');
  revalidatePath('/admin/settings', 'layout');
}
