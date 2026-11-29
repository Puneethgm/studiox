import type { Metadata } from 'next';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = {
  title: `Login — ${PRODUCT.domain}`,
  description: `Log in to your ${PRODUCT.domain} account to manage your fitness studio leads, messaging, and operations from a single dashboard.`,
  robots: 'noindex, follow',
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* login.webp is a CSS background-image, so the browser only discovers it after parsing
         the page's CSS — by then the page has already painted, so it pops in late. Preloading
         it here starts the fetch immediately, in parallel with everything else. */}
      <link rel="preload" as="image" href="/login.webp" fetchPriority="high" />
      {children}
    </>
  );
}
