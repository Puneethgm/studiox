import { brandColor } from './brand';
import { FONT_FAMILY_STACKS, type PageBlock, type PageBackground, type PageFontFamily } from './types';

// Used both by the admin builder (starting point when a studio has never
// customized the page) and the public trial payment page (fallback render
// when the studio has no saved layout) — kept in one place so they can never
// drift apart.
export const CANVAS_WIDTH = 390;
export const CANVAS_MIN_HEIGHT = 600;

export function defaultTrialPageBackground(): PageBackground {
  return { color: '#f8f5f1' };
}

const INK = '#030302';
const GREY = '#6b6862';
const FIELD = { backgroundColor: '#ffffff', textColor: INK, labelColor: '#4a4742' };

/** `brandColor` is the business's colour for the Pay button (ink when missing or unreadable). */
export function defaultTrialPageBlocks(brand?: string): PageBlock[] {
  const at = (id: string, type: PageBlock['type'], y: number, height: number, content: PageBlock['content']): PageBlock =>
    ({ id, type, x: 20, y, width: 350, height, zIndex: 1, content });
  return [
    at('default-heading', 'text', 20, 34, { text: 'Almost there', fontSize: 26, color: INK, weight: 'normal', fontFamily: 'serif' }),
    at('default-subheading', 'text', 60, 22, { text: 'A few quick details, then secure payment.', fontSize: 14, color: GREY, weight: 'normal', fontFamily: 'system' }),
    at('default-name', 'name_field', 98, 62, { label: 'Full name', ...FIELD }),
    at('default-email', 'email_field', 172, 62, { label: 'Email', ...FIELD }),
    at('default-gender', 'gender_field', 246, 62, { label: 'Gender (optional)', ...FIELD }),
    at('default-dob', 'dob_field', 320, 62, { label: 'Date of birth (optional)', ...FIELD }),
    at('default-amount', 'amount_display', 398, 44, { label: 'Total due today', backgroundColor: '#ffffff', textColor: INK, labelColor: GREY }),
    at('default-card', 'card_fields', 458, 88, {}),
    at('default-pay', 'pay_button', 566, 44, { label: 'Pay {amount}', color: brandColor(brand) }),
  ];
}

/** "Pay {amount}" -> "Pay $25.00". Without an amount the placeholder just goes. */
export const payLabel = (label: string, amount: string | null | undefined): string =>
  label.replace(/\{amount\}/g, amount ?? '').replace(/\s{2,}/g, ' ').trim() || 'Pay';

/**
 * A text block's font. The default page's heading is the site's serif (Newsreader); every
 * other text, including a "Serif" block a business adds, keeps the builder's font stack.
 */
export const textFont = (blockId: string, family: PageFontFamily): string =>
  blockId === 'default-heading' && family === 'serif'
    ? 'var(--font-serif), Georgia, serif'
    : FONT_FAMILY_STACKS[family] ?? FONT_FAMILY_STACKS.system;

/** Grows the canvas as blocks are placed further down — never clips content, always scrollable. */
export function computeCanvasHeight(blocks: PageBlock[]): number {
  return blocks.reduce((max, b) => Math.max(max, b.y + b.height), CANVAS_MIN_HEIGHT) + 40;
}
