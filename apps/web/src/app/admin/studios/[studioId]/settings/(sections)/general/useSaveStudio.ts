'use client';

import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import type { SaveResult } from '@/components/ui/FormCard';
import { redirectToLoginFromHere } from '@/lib/sessionGuard';
import type { Studio } from '@/lib/types';
import { updateStudioSettings } from '../../actions';

/** The fields General reads. Pages hand the cards this slice, so the business's knowledge base never rides along in every card's props. */
export type GeneralStudio = Pick<Studio, 'id' | 'slug' | 'name' | 'contactEmail' | 'contactPhone' | 'currency' | 'trialAmountSgd' | 'brandColor' | 'logoUrl' | 'active' | 'managedBy1Hero'>;

type Data = Parameters<typeof updateStudioSettings>[2];

/**
 * Saves some fields of the business through the existing Server Action and answers in the shape FormCard wants.
 * Never throws: a dead session goes to the sign-in page, anything else comes back as a message to show under the card.
 * After a save the page refreshes so the sidebar, the top bar and the public form see the new name, logo and colour.
 */
export function useSaveStudio(studio: { id: string; slug: string }) {
  const router = useRouter();
  return useCallback(async (data: Data): Promise<SaveResult> => {
    try {
      const res = await updateStudioSettings(studio.id, studio.slug, data);
      if (res.ok) { router.refresh(); return { ok: true }; }
      if (res.code === 'unauthorized') redirectToLoginFromHere();
      return { ok: false, error: res.error, fieldErrors: res.details };
    } catch {
      return { ok: false, error: 'Couldn’t save. Check your connection and try again.' };
    }
  }, [studio.id, studio.slug, router]);
}
