// The payment page's rules (screen 47), kept free of React so they can be checked: logic.check.ts.
import type { PageBlock, PageBlockType } from '../../../lib/types';
import { CANVAS_MIN_HEIGHT, CANVAS_WIDTH, defaultTrialPageBlocks } from '../../../lib/trialPageDefaults';
import { fieldError } from '../../l/[studioSlug]/[campaignSlug]/leadRules';

export type PayMode = 'trial' | 'plan' | 'signup' | 'preview';

export interface LeadInfo {
  leadName: string;
  studioName: string;
  alreadyPurchased: boolean;
  /** Neither is documented in the lead answer today (BACKEND-NEEDS.md, "Public payment page"). Used when the API does send them. */
  studioSlug?: string;
  trialSlot?: string;
}

export const MESSAGES = {
  preview: 'This is a preview, so payments are turned off.',
  name: 'Enter your full name',
  email: 'Enter a valid email, like name@example.com',
  notReady: 'The payment form is still loading. Try again in a moment.',
  details: 'Couldn’t save your details. Try again.',
  intent: 'Couldn’t start the payment. Try again.',
  declined: 'The payment didn’t go through. Try another card.',
  network: 'Couldn’t connect. Check your connection and try again.',
  slot: 'That time couldn’t be booked. Pick another time or try again.',
} as const;

export function pageTitle(mode: PayMode, business?: string, planName?: string): string {
  const of = (head: string) => (business ? `${head} · ${business}` : head);
  if (mode === 'preview') return of('Preview');
  if (mode === 'plan' && planName) return of(planName);
  return of('Pay for your trial');
}

export type DetailErrors = { name?: string; email?: string };

export function detailErrors(name: string, email: string): DetailErrors {
  const out: DetailErrors = {};
  if (!name.trim()) out.name = MESSAGES.name;
  if (fieldError('email', email)) out.email = MESSAGES.email; // 44's email rule
  return out;
}

/** What the trial costs, in minor units. 0 or missing falls back to 2500, as the page always has (BACKEND-NEEDS.md, "Public payment page"). */
export const trialAmount = (minor: number | undefined): number => (minor && minor > 0 ? minor : 2500);

/** A link safe to open from the page, or undefined. */
export function httpsUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  try { return new URL(url).protocol === 'https:' ? url : undefined; } catch { return undefined; }
}

/** Top to bottom, then left to right: the DOM order, so keyboard and screen readers follow what is seen. */
export const readingOrder = (blocks: PageBlock[]): PageBlock[] => [...blocks].sort((a, b) => a.y - b.y || a.x - b.x);

const REQUIRED_TO_PAY: PageBlockType[] = ['name_field', 'email_field', 'card_fields', 'pay_button'];
const SAFETY_GAP = 12;

/**
 * Payment must always work: a saved page without a name field, email field, card fields or pay button gets the missing
 * ones after its last block, in that order, in the default style. Preview takes no payment, so it is left as saved.
 */
export function withSafetyNet(blocks: PageBlock[], mode: PayMode, brand: string): { blocks: PageBlock[]; added: PageBlockType[] } {
  const added = mode === 'preview' ? [] : REQUIRED_TO_PAY.filter((t) => !blocks.some((b) => b.type === t));
  if (!added.length) return { blocks, added };
  const defaults = defaultTrialPageBlocks(brand);
  let y = blocks.reduce((max, b) => Math.max(max, b.y + b.height), 0);
  const extra = added.map((type) => {
    const d = defaults.find((b) => b.type === type)!;
    const block: PageBlock = { ...d, id: `safety-${type}`, y: y + SAFETY_GAP, x: (CANVAS_WIDTH - d.width) / 2 };
    y = block.y + block.height;
    return block;
  });
  return { blocks: [...blocks, ...extra], added };
}

/**
 * The native (390px) canvas when something needs more room than it was given (long text, a message under a field):
 * every block whose top is at or below that block's original bottom moves down by the extra height, so nothing overlaps.
 * Two blocks side by side that both grow push by the larger of the two, not the sum.
 */
export function pushDown(blocks: PageBlock[], growth: Record<string, number>): { tops: Record<string, number>; height: number } {
  const ordered = readingOrder(blocks);
  const shift: Record<string, number> = {};
  const tops: Record<string, number> = {};
  let bottom = CANVAS_MIN_HEIGHT;
  for (const b of ordered) {
    let s = 0;
    for (const above of ordered) {
      const grew = growth[above.id] ?? 0;
      // `above` has been placed already: its bottom is at or above b's top, so it sorts before b.
      if (grew > 0 && above !== b && above.y + above.height <= b.y) s = Math.max(s, (shift[above.id] ?? 0) + grew);
    }
    shift[b.id] = s;
    tops[b.id] = b.y + s;
    bottom = Math.max(bottom, b.y + s + b.height + (growth[b.id] ?? 0));
  }
  return { tops, height: bottom + 40 }; // computeCanvasHeight's margin
}
