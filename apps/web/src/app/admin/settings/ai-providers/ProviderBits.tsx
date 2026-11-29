import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';
import { GeminiMark, OpenAIMark } from '@/components/ai-provider-icons';
import { BrandLogo } from '@/components/site/BrandLogo';
import type { AIProvider } from '../ai-provider-actions';
import { STATUS_PILL, type ProviderStatus } from './providerState';

/** 20px provider logo. Groq and Claude are the supplied app-icon tiles (their names already sit next to them). */
export function ProviderLogo({ provider }: { provider: AIProvider }) {
  if (provider === 'groq') return <BrandLogo name="Groq" size={20} />;
  if (provider === 'claude') return <BrandLogo name="Claude" size={20} />;
  return (
    <span className={cn('grid h-5 w-5 shrink-0 place-items-center', provider === 'openai' && 'dark:invert')}>
      {provider === 'gemini' ? <GeminiMark className="h-5 w-5" /> : <OpenAIMark className="h-5 w-5" />}
    </span>
  );
}

/** Grey circle with the try-order number (providers and models). */
export function OrderChip({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-zinc-100 text-[13px] font-medium text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
      {n}
    </span>
  );
}

export function StatusPill({ status, className }: { status: ProviderStatus; className?: string }) {
  const { label, tone } = STATUS_PILL[status];
  return <Badge tone={tone} size="md" className={className}>{label}</Badge>;
}
