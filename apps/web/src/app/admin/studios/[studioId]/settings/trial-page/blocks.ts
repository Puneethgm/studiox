// Pure helpers for the trial page builder: block defaults, placement rules, undo history. No React, so they can be checked with tsx.
import type {
  PageBackground, PageBlock, PageBlockType, PageFontFamily,
  TextBlockContent, ImageBlockContent, VideoBlockContent, FieldBlockContent, AmountBlockContent, PayButtonBlockContent,
} from '@/lib/types';
import { defaultTrialPageBlocks, CANVAS_WIDTH } from '@/lib/trialPageDefaults';
import { normalizeColor } from '@/lib/color';

export const INK = '#121318';
export const GRID = 8;
export const MIN_W = 40;
export const MIN_H = 24;

export const FONT_OPTIONS: { value: PageFontFamily; label: string }[] = [
  { value: 'system', label: 'System (default)' },
  { value: 'serif', label: 'Serif' },
  { value: 'georgia', label: 'Georgia' },
  { value: 'times', label: 'Times New Roman' },
  { value: 'trebuchet', label: 'Trebuchet MS' },
  { value: 'verdana', label: 'Verdana' },
  { value: 'monospace', label: 'Monospace' },
  { value: 'courier', label: 'Courier New' },
];

/** width, height for the Size presets. */
export const SIZE_PRESETS: { key: string; label: string; size: [number, number] }[] = [
  { key: 'small', label: 'Small', size: [160, 40] },
  { key: 'medium', label: 'Medium', size: [260, 60] },
  { key: 'large', label: 'Large', size: [350, 100] },
  { key: 'full', label: 'Full', size: [350, 200] },
];

export const BLOCK_LABEL: Record<PageBlockType, string> = {
  text: 'Text',
  image: 'Image',
  video: 'Video',
  name_field: 'Name',
  email_field: 'Email',
  gender_field: 'Gender',
  dob_field: 'Date of birth',
  amount_display: 'Amount',
  card_fields: 'Card fields',
  pay_button: 'Pay button',
};

/** Blocks that can be on the page once. Card fields and Pay button are also required, so they can't be deleted (Save needs exactly one of each). */
export const ONCE_ONLY = new Set<PageBlockType>(['name_field', 'email_field', 'gender_field', 'dob_field', 'amount_display', 'card_fields', 'pay_button']);
export const REQUIRED = new Set<PageBlockType>(['card_fields', 'pay_button']);

/** The business's brand colour as #rrggbb, or ink when it is missing or unreadable. */
export const brandOrInk = (brandColor?: string) => (brandColor?.trim() ? normalizeColor(brandColor) : INK);

/** The page a business sees before it saves anything: the shared default (also what the public page falls back to), with the Pay button in the brand colour. */
export const builderDefaults = (brandColor?: string): PageBlock[] => defaultTrialPageBlocks(brandOrInk(brandColor));

const FIELD: Omit<FieldBlockContent, 'label'> = { backgroundColor: '#ffffff', textColor: '#1f2937', labelColor: '#9ca3af' };

export function newBlockDefaults(type: PageBlockType, zIndex: number, brandColor?: string): Omit<PageBlock, 'id'> {
  const at = { x: 24, y: 24, zIndex };
  switch (type) {
    case 'text':
      return { type, ...at, width: 300, height: 40, content: { text: 'New text', fontSize: 16, color: '#111827', weight: 'normal', fontFamily: 'system', italic: false, underline: false, align: 'left' } satisfies TextBlockContent };
    case 'image':
      return { type, ...at, width: 300, height: 160, content: { url: '' } satisfies ImageBlockContent };
    case 'video':
      return { type, ...at, width: 300, height: 180, content: { url: '' } satisfies VideoBlockContent };
    case 'name_field':
      return { type, ...at, width: 300, height: 58, content: { label: 'Full Name', ...FIELD } };
    case 'email_field':
      return { type, ...at, width: 300, height: 58, content: { label: 'Email', ...FIELD } };
    case 'gender_field':
      return { type, ...at, width: 300, height: 58, content: { label: 'Gender', ...FIELD } };
    case 'dob_field':
      return { type, ...at, width: 300, height: 58, content: { label: 'Date of Birth', ...FIELD } };
    case 'amount_display':
      return { type, ...at, width: 300, height: 36, content: { label: 'Total due today', backgroundColor: '#f9fafb', textColor: '#111827', labelColor: '#6b7280' } satisfies AmountBlockContent };
    case 'pay_button':
      return { type, ...at, width: 300, height: 50, content: { label: 'Pay now', color: brandOrInk(brandColor) } satisfies PayButtonBlockContent };
    case 'card_fields':
      return { type, ...at, width: 300, height: 130, content: {} };
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));
export const snap = (n: number) => Math.round(n / GRID) * GRID;

/** Where a block lands when it is moved to (x, y): on the 8px grid (unless `free`), inside the canvas sides, never above the top. */
export function place(b: Pick<PageBlock, 'width'>, x: number, y: number, free = false): { x: number; y: number } {
  const fit = free ? Math.round : snap;
  return { x: clamp(fit(x), 0, CANVAS_WIDTH - b.width), y: Math.max(0, fit(y)) };
}

/** A size change that stays inside the canvas: the width is capped at the room to the right of x, or, with `shift`, x moves left to make room. */
export function resized(b: Pick<PageBlock, 'x' | 'width' | 'height'>, width: number, height: number, shift = false): { x: number; width: number; height: number } {
  const w = clamp(Math.round(width), MIN_W, CANVAS_WIDTH);
  const h = Math.max(MIN_H, Math.round(height));
  if (shift) return { x: clamp(b.x, 0, CANVAS_WIDTH - w), width: w, height: h };
  return { x: b.x, width: clamp(w, MIN_W, CANVAS_WIDTH - b.x), height: h };
}

/** The video id in a YouTube link (watch, youtu.be, embed, shorts), or null. */
export function youtubeId(url: string): string | null {
  const m = url.trim().match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?:[?&#/]|$)/i);
  return m ? m[1]! : null;
}

/** The trial price for the Amount block: stored in minor units, shown with the business currency ("USD 15.00"). Null when it is 0 or unset. */
export function formatTrialPrice(minor: number | undefined, currency?: string): string | null {
  if (!minor || minor <= 0) return null;
  const code = (currency || 'SGD').toUpperCase();
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: code, currencyDisplay: 'code' }).format(minor / 100).replace(/ /g, ' ');
  } catch {
    return `${code} ${(minor / 100).toFixed(2)}`;
  }
}

export const isLink = (v: string) => !v || /^(https?:\/\/|\/)\S+$/i.test(v);

// ───────── Undo / redo ─────────
// The page is one value: its blocks and background. Selection is not part of it.

export type Doc = { blocks: PageBlock[]; background: PageBackground };
export type History = { past: Doc[]; present: Doc; future: Doc[]; key?: string; at: number };
export type HistoryAction =
  | { type: 'edit'; update: (d: Doc) => Doc; key?: string; at: number }
  | { type: 'undo' }
  | { type: 'redo' };

export const startHistory = (present: Doc): History => ({ past: [], present, future: [], at: 0 });
const LIMIT = 100;
const COALESCE_MS = 1000;

/** `edit`s that share a `key` and come within a second of each other (typing, colour drags, nudges, resizing) are one undo step. */
export function historyReducer(h: History, a: HistoryAction): History {
  if (a.type === 'undo') {
    const prev = h.past[h.past.length - 1];
    return prev ? { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], at: 0 } : h;
  }
  if (a.type === 'redo') {
    const [next, ...rest] = h.future;
    return next ? { past: [...h.past, h.present], present: next, future: rest, at: 0 } : h;
  }
  const next = a.update(h.present);
  if (next === h.present) return h;
  if (a.key && a.key === h.key && a.at - h.at < COALESCE_MS) return { ...h, present: next, future: [], at: a.at };
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [], key: a.key, at: a.at };
}
