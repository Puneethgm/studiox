import { cn } from '@/lib/cn';

// The one field style for the whole app: 12px radius, hairline border, ink focus ring.
// `sm` = 32px (compact pickers in toolbars and panels), `dense` = 36px (settings forms), `md` = 40px (admin forms), `lg` = 44px (wizards, public forms). Input, Select, Textarea, TextField and the
// country picker all take their look from here, so a change here changes every field.
// (Class names are written out in full: Tailwind can't see classes assembled from template strings.)
export type FieldSize = 'sm' | 'dense' | 'md' | 'lg';
export const FIELD_HEIGHT: Record<FieldSize, string> = { sm: 'h-8 text-[14px]', dense: 'h-9 text-[14px]', md: 'h-10', lg: 'h-11' };

const BASE =
  'rounded-[12px] border border-[var(--border-default)] bg-white text-[14px] text-[var(--text-primary)] transition-[border-color,box-shadow] duration-200 hover:border-zinc-300 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-zinc-700';

/** Native `<input>`, `<select>` and `<textarea>`: the element itself is the field. */
export const fieldControl = (size: FieldSize = 'md', invalid = false) =>
  cn(
    BASE,
    'w-full placeholder:text-zinc-400 dark:placeholder:text-zinc-600 disabled:cursor-not-allowed disabled:opacity-60',
    'focus-visible:outline-none focus-visible:border-site-ink2 focus-visible:ring-4 focus-visible:ring-site-ink2/[.06] dark:focus-visible:border-zinc-300',
    invalid && 'border-red-500 hover:border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/15',
    FIELD_HEIGHT[size],
  );

/** A wrapper around a bare input when the field has a prefix/suffix (slug chip, badge, icon). */
export const fieldShell = (size: FieldSize = 'lg', invalid = false) =>
  cn(
    BASE,
    'flex w-full items-center',
    'focus-within:border-site-ink2 focus-within:ring-4 focus-within:ring-site-ink2/[.06] dark:focus-within:border-zinc-300',
    invalid && 'border-red-500 hover:border-red-500 focus-within:border-red-500 focus-within:ring-red-500/15',
    FIELD_HEIGHT[size],
  );
