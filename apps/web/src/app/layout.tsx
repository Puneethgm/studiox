import type { Metadata } from 'next';
import { headers } from 'next/headers';
import './globals.css';
import { geist, newsreader } from '@/components/site/fonts';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = {
  title: `${PRODUCT.name} — Multi-Studio Gym Marketing & AI Operations`,
  description: 'Automate lead streams, cross-channel messaging, member billing, and instant AI replies for fitness studios and gyms. Manage all your locations from a single dashboard.',
  keywords: [
    PRODUCT.name,
    PRODUCT.domain,
    'studio operations',
    'fitness studio software',
    'gym marketing automation',
    'Instagram auto-replies gym',
    'multi-studio management',
    'lead pipeline fitness',
    'gym owner CRM'
  ],
  icons: {
    icon: PRODUCT.favicon,
    shortcut: PRODUCT.favicon,
    apple: PRODUCT.appleIcon,
  },
  openGraph: {
    title: `${PRODUCT.name} — Multi-Studio Gym Marketing & AI Operations`,
    description: 'Automate lead streams, cross-channel messaging, member billing, and instant AI replies for fitness studios.',
    url: `https://${PRODUCT.domain}`,
    siteName: PRODUCT.domain,
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: `${PRODUCT.name} — Gym Marketing & AI Operations`,
    description: 'Automate lead streams, cross-channel messaging, member billing, and instant AI replies.',
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the request keeps every page rendered per request, so
  // src/middleware.ts's per-request CSP nonce (platform-security-hardening
  // task 8.1) stays available to any page that renders its own inline
  // script. Nothing in this layout needs it directly anymore — the old
  // dark/glass FOUC script is gone now that the app is white-only (ported
  // design, see ThemeProvider.tsx) — but don't remove this line.
  await headers();
  return (
    <html lang="en" className={`${geist.variable} ${newsreader.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
