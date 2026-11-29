import { cn } from '@/lib/cn';
import { renderFormatted, fillTokens } from './format';

/**
 * A plain chat bubble showing what the customer will see: tokens filled with the samples, `*bold*` and `_italic_` rendered,
 * the optional image above the text, and a character count under it. Not a copy of any app's chrome.
 */
export function MessagePreview({ text, samples, imageUrl, businessName, className }: {
  text: string; samples: Record<string, string>; imageUrl?: string; businessName?: string; className?: string;
}) {
  const filled = fillTokens(text, samples);
  return (
    <div className={className}>
      <div className="rounded-[14px] bg-site-sand/60 p-3">
        {businessName && <p className="mb-1.5 text-[12px] text-site-ink/60">{businessName}</p>}
        <div className="max-w-[360px] overflow-hidden rounded-[12px] rounded-tl-[4px] bg-[#D9F2DF] text-[14px] leading-[20px] text-site-ink2 shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element -- a user-supplied URL; plain <img> */}
          {imageUrl && <img src={imageUrl} alt="" className="block max-h-[200px] w-full object-cover" />}
          <p className={cn('whitespace-pre-wrap break-words px-3 py-2', !filled.trim() && 'text-site-ink/45')}>
            {filled.trim() ? renderFormatted(filled) : 'Your message appears here.'}
          </p>
        </div>
      </div>
      <p className="mt-1.5 text-[12px] text-site-ink/60">{text.length.toLocaleString('en-US')} {text.length === 1 ? 'character' : 'characters'}</p>
    </div>
  );
}
