import type { Metadata } from 'next';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = {
  title: `Pricing — ${PRODUCT.name}`,
  description: 'Simple plans for businesses of every size: one inbox, AI agents, pipelines and payments. Upgrade, downgrade or cancel any time.',
  keywords: [
    `${PRODUCT.name} pricing`,
    'unified inbox pricing',
    'AI customer messaging pricing',
    'social inbox software cost',
    'multi-location business software pricing',
  ],
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
