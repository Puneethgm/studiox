import type { Metadata } from 'next';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = {
  title: `${PRODUCT.name} — One inbox and AI agents for every customer conversation`,
  description: 'Bring Instagram, WhatsApp, Facebook and TikTok into one inbox, with AI agents that reply in seconds, pipelines, campaigns and payments for any business that talks to customers.',
  keywords: [
    PRODUCT.name,
    'unified inbox',
    'AI customer messaging',
    'WhatsApp business inbox',
    'Instagram DM management',
    'AI agents for business',
    'lead pipeline',
    'social media management',
    'multi-location business software',
  ],
  other: {
    'facebook-domain-verification': 'i6qlqq1nelqkbdu4y9udtaysxj29oc',
  },
};

export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
