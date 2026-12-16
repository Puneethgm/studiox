import type { Metadata } from 'next';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = {
  title: `${PRODUCT.name} — The all-in-one AI platform for fitness studios`,
  description: 'Everything your fitness studio needs in one platform: a unified inbox, AI that replies in under 30 seconds, lead pipeline, campaigns, analytics, member retention and billing.',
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
    'fitness studio software',
    'gym lead management',
  ],
  other: {
    'facebook-domain-verification': 'i6qlqq1nelqkbdu4y9udtaysxj29oc',
  },
};

export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
