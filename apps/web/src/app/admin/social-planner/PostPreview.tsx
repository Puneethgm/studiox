'use client';

import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { BrandLogo, type BrandName } from '@/components/site/BrandLogo';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { cn } from '@/lib/cn';
import { PLATFORM_SHORT, type PlatformName } from './data';

const LOGO: Record<PlatformName, BrandName> = { Instagram: 'Instagram', Facebook: 'Facebook', 'Google Ads': 'Google Ads', 'X (Twitter)': 'X' };

interface PreviewProps { platform: PlatformName | ''; name: string; logoUrl?: string; copy: string; mediaUrl: string }

function Media({ url, className }: { url: string; className?: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [url]);
  if (bad) return null;
  return /\.(mp4|mov)(\?|$)/i.test(url)
    ? <video src={`${url}#t=0.1`} muted playsInline preload="metadata" onError={() => setBad(true)} className={cn('w-full object-cover', className)} />
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={url} alt="" onError={() => setBad(true)} className={cn('w-full object-cover', className)} />;
}

function Avatar({ name, logoUrl }: { name: string; logoUrl?: string }) {
  const [bad, setBad] = useState(false);
  return logoUrl && !bad
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={logoUrl} alt="" onError={() => setBad(true)} className="h-8 w-8 shrink-0 rounded-full object-cover" />
    : <InitialsTile name={name} className="h-8 w-8 rounded-full text-[12px]" />;
}

/**
 * The post as a plain card in the chosen platform's layout: the business's real logo (or initials) and name, the copy,
 * and the attached media if there is one. No likes, counts, "Sponsored" label or stand-in picture.
 */
export function PostPreview({ platform, name, logoUrl, copy, mediaUrl }: PreviewProps) {
  const text = copy.trim() ? <p className="whitespace-pre-wrap break-words text-[15px] leading-[22px] text-site-ink2">{copy}</p> : null;
  const shell = 'overflow-hidden rounded-[12px] border border-[var(--border-default)] bg-white';
  if (!platform) return <p className="text-[14px] text-site-ink/60">Pick a platform to see how the post will look.</p>;
  if (!text && !mediaUrl) return <div className={cn(shell, 'px-4 py-6 text-center text-[14px] text-site-ink/60')}>Write the post to see it here.</div>;

  const head = (
    <div className="flex items-center gap-2.5">
      <Avatar name={name} logoUrl={logoUrl} />
      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-site-ink2">{name}</span>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] text-site-ink/55"><BrandLogo name={LOGO[platform]} size={16} />{PLATFORM_SHORT[platform]}</span>
    </div>
  );

  // Instagram: picture first, then "name caption". X: avatar beside the text, a rounded picture. Facebook and Google Ads: text, then the picture.
  if (platform === 'Instagram') {
    return (
      <div className={shell}>
        <div className="px-3 py-2.5">{head}</div>
        {mediaUrl && <Media url={mediaUrl} className="aspect-square" />}
        {text && <div className="px-3 py-2.5"><p className="whitespace-pre-wrap break-words text-[15px] leading-[22px] text-site-ink2"><span className="font-semibold">{name}</span> {copy}</p></div>}
      </div>
    );
  }
  if (platform === 'X (Twitter)') {
    return (
      <div className={cn(shell, 'flex gap-2.5 p-3')}>
        <Avatar name={name} logoUrl={logoUrl} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-site-ink2">{name}</span><BrandLogo name="X" size={16} /></div>
          {text}
          {mediaUrl && <div className="overflow-hidden rounded-[12px] border border-[var(--border-default)]"><Media url={mediaUrl} className="aspect-[16/9]" /></div>}
        </div>
      </div>
    );
  }
  return (
    <div className={shell}>
      <div className="space-y-2.5 px-3 pb-3 pt-2.5">{head}{text}</div>
      {mediaUrl && <Media url={mediaUrl} className="aspect-[1.91/1]" />}
    </div>
  );
}

/** A collapsible "Preview" in the sheet. Closed to start with: the form stays short. */
export function PreviewSection(props: PreviewProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button
        type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        className="-mx-1 flex w-[calc(100%+8px)] items-center justify-between rounded-[10px] px-1 py-1 text-[14px] font-medium text-slate-700 outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30"
      >
        Preview
        <ChevronDown className={cn('h-4 w-4 text-site-ink/55 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && <div id={id} className="mt-2"><PostPreview {...props} /></div>}
    </div>
  );
}
