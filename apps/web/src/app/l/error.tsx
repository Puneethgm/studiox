'use client';

import { useRouter } from 'next/navigation';
import { startTransition } from 'react';
import { PublicFrame } from './[studioSlug]/[campaignSlug]/frame';

// Any failure on a public campaign link. No technical details: the visitor can't act on them.
export default function PublicLinkError({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  return (
    <PublicFrame center footer={false}>
      <meta name="robots" content="noindex" />
      <div className="mx-auto w-full max-w-[440px] px-4 py-10">
        <div className="rounded-[20px] border border-[#ECE8E2] bg-white p-8 text-center shadow-[0_1px_2px_rgba(3,3,2,.04),0_16px_40px_-16px_rgba(3,3,2,.14)]">
          <h1 className="font-display text-[32px] font-normal leading-[1.15] tracking-[-0.02em]">Something went wrong</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[#6B6862]">We couldn’t load this page. Try again in a moment.</p>
          <button
            type="button"
            // The page failed on the server, so ask the server again as well as re-rendering.
            onClick={() => startTransition(() => { router.refresh(); reset(); })}
            className="mt-6 inline-flex h-11 items-center rounded-full bg-site-ink2 px-6 text-[15px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2 focus-visible:ring-offset-2"
          >
            Try again
          </button>
        </div>
      </div>
    </PublicFrame>
  );
}
