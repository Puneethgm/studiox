import type { ReactNode } from 'react';
import { PaperHills, SkyCloud, SkyLayers } from '@/components/site/Sky';
import { cn } from '@/lib/cn';
import { Tabs } from './Tabs';

export type PreviewMode = 'page' | 'form';

/**
 * The website's sky stage (SkyLayers + halftone clouds + paper hills) holding a product window with a URL pill.
 * Top-left "Live preview" glass pill with a pulsing dot, top-right "Campaign page / Form" glass toggle.
 * `chip` overlaps the window's top-left corner; `aside` (e.g. LaunchReadiness) sits on top of its bottom-right corner.
 */
export function LivePreviewStage({
  url,
  mode,
  onModeChange,
  chip,
  aside,
  children,
  className,
}: {
  url: string;
  mode: PreviewMode;
  onModeChange: (m: PreviewMode) => void;
  chip?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label="Live preview" className={cn('relative isolate overflow-clip rounded-[24px] px-5 pb-6 pt-5 sm:px-7', className)}>
      <SkyLayers />
      <SkyCloud variant={1} className="right-[-70px] top-[16px] w-[260px] opacity-90" />
      <SkyCloud variant={2} className="left-[-110px] top-[300px] w-[240px] opacity-80" />
      <PaperHills className="h-[110px]" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/assets/leaves-soft.webp" alt="" aria-hidden className="pointer-events-none absolute -left-8 bottom-4 w-[150px] -rotate-[18deg] opacity-90" />

      <div className="relative flex items-center justify-between gap-3">
        <span className="site-glass inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] font-medium text-site-ink2">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-site-pulse opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-site-pulse" />
          </span>
          Live preview
        </span>
        <Tabs
          variant="glass"
          label="Preview"
          value={mode}
          onChange={onModeChange}
          items={[{ key: 'page', label: 'Campaign page' }, { key: 'form', label: 'Form' }]}
        />
      </div>

      <div className="relative mx-auto mt-6 max-w-[520px] pb-[72px]">
        <div className="site-shadow-block overflow-hidden rounded-2xl bg-white">
          <div className="flex h-9 items-center gap-1.5 border-b border-slate-100 bg-[#FBFAF8] px-3.5">
            <i className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
            <i className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
            <i className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
            <span className="mx-auto max-w-[70%] -translate-x-5 truncate rounded-md bg-[#F2EFE9] px-3 py-0.5 text-[11.5px] text-slate-500">{url}</span>
          </div>
          <div className="no-scrollbar h-[500px] overflow-y-auto">{children}</div>
        </div>
        {chip && <div className="absolute -left-4 top-12 z-10">{chip}</div>}
        {aside && <div className="absolute -right-3 bottom-0 z-10 w-[min(300px,80%)]">{aside}</div>}
      </div>
    </section>
  );
}
