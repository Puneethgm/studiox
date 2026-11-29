'use client';

// The campaign form fields that New campaign (screen 19) and the Edit details sheet (screen 20) share: the label and hint styles,
// the field error and the link field.

import type { Ref } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';

export const labelCls = 'mb-1.5 block text-[14px] font-medium text-site-ink2';
export const hintCls = 'mt-1.5 text-[13px] leading-4 text-site-ink/55';
const textBtn = 'rounded px-1 text-[14px] font-medium text-site-ink2 hover:bg-site-ink/[.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30';

export const FieldError = ({ id, children }: { id: string; children?: string }) =>
  children ? <p id={id} role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">{children}</p> : null;

/**
 * The public page's link, "…/l/{business}/{slug}": shown as a grey box with "Edit"; while editing, the fixed prefix and an input with
 * "Reset". The caller owns the value (clean it with `typingSlug` on change and `campaignSlug` on blur).
 */
export function LinkField({ prefix, value, editing, onEdit, onChange, onBlur, onReset, inputRef, error, disabled, fullUrl, emptyText, hint, warning }: {
  prefix: string;
  value: string;
  editing: boolean;
  onEdit: () => void;
  onChange: (typed: string) => void;
  onBlur: () => void;
  onReset: () => void;
  inputRef?: Ref<HTMLInputElement>;
  error?: string;
  disabled?: boolean;
  /** Shown on hover in the grey box. */
  fullUrl?: string;
  /** Shown in the grey box in place of the link (19: a name that makes no link). */
  emptyText?: string;
  hint: string;
  /** A caution under the field, for as long as it is passed. */
  warning?: string;
}) {
  const box = (
    <div className="flex min-h-9 items-center gap-2 rounded-[12px] bg-[#F2EFEA] px-3 py-1.5">
      <p className="min-w-0 flex-1 truncate font-mono text-[14px] leading-5">
        {emptyText
          ? <span className="font-sans text-[14px] text-site-ink/60">{emptyText}</span>
          : <><span className="text-site-ink/55">{prefix}</span><span className="text-site-ink2">{value}</span></>}
      </p>
      <button type="button" onClick={onEdit} disabled={disabled} className={textBtn}>Edit</button>
    </div>
  );
  return (
    <div>
      <p className={labelCls} id="link-label">Link</p>
      {editing ? (
        <>
          <div className="flex items-center gap-2">
            <div className={cn(
              'flex h-9 min-w-0 flex-1 items-center overflow-hidden rounded-[12px] border bg-white transition-[border-color,box-shadow]',
              error ? 'border-red-500 focus-within:ring-4 focus-within:ring-red-500/15' : 'border-[var(--border-default)] focus-within:border-site-ink2 focus-within:ring-4 focus-within:ring-site-ink2/[.06]',
            )}>
              <span className="flex h-full max-w-[38%] shrink-0 items-center truncate border-r border-[#ECE8E2] bg-[#F2EFEA] px-2.5 font-mono text-[14px] text-site-ink/55 sm:max-w-[55%] sm:px-3"><span className="truncate">{prefix}</span></span>
              <input
                ref={inputRef} aria-labelledby="link-label" aria-invalid={!!error || undefined} aria-describedby={error ? 'slug-error' : 'slug-hint'}
                value={value} disabled={disabled} spellCheck={false} autoCapitalize="none" autoCorrect="off"
                onChange={(e) => onChange(e.target.value)} onBlur={onBlur}
                className="h-full w-full min-w-0 bg-transparent px-2.5 font-mono text-[14px] text-site-ink2 outline-none"
              />
            </div>
            <button type="button" onClick={onReset} disabled={disabled} className={textBtn}>Reset</button>
          </div>
          {error ? <FieldError id="slug-error">{error}</FieldError> : <p id="slug-hint" className={hintCls}>{hint}</p>}
        </>
      ) : (
        <>
          {fullUrl ? <Tooltip label={fullUrl}><div>{box}</div></Tooltip> : box}
          {error ? <FieldError id="slug-error">{error}</FieldError> : <p className={hintCls}>{hint}</p>}
        </>
      )}
      {warning && <p role="status" className="mt-2 rounded-[10px] bg-site-butter/60 px-3 py-2 text-[13px] leading-4 text-site-ink2">{warning}</p>}
    </div>
  );
}
