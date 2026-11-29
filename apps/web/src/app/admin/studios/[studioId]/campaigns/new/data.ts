// Pure logic for New campaign (screen 19): the link rules, the plan chips and the error banner. Self-check: data.check.ts.

export const SLUG_MAX = 60;

const loose = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');

/** The link made from a name: lowercase, accents stripped, anything else a single dash, ends trimmed, at most 60. */
export const campaignSlug = (s: string) => loose(s).replace(/^-+/, '').slice(0, SLUG_MAX).replace(/-+$/, '');
/** The same rules while typing in the edit box, but one trailing dash may stay (so "spring-sale" can be typed); trimmed on blur and submit. */
export const typingSlug = (s: string) => loose(s).replace(/^-+/, '').slice(0, SLUG_MAX);

/** Adds the plans in `text` (one, or several split by new lines or commas): trimmed, blanks and case-insensitive repeats skipped. */
export function addPlans(current: string[], text: string): { plans: string[]; repeats: string[] } {
  const plans = [...current];
  const repeats: string[] = [];
  for (const raw of text.split(/[\r\n,]+/)) {
    const p = raw.trim();
    if (!p) continue;
    const have = plans.find((x) => x.toLowerCase() === p.toLowerCase());
    if (have) repeats.push(have);
    else plans.push(p);
  }
  return { plans, repeats };
}

export const FIELDS = ['name', 'slug', 'description', 'fitnessPlans'] as const;
export type Field = (typeof FIELDS)[number];
export type Errors = Partial<Record<Field, string>>;

export const SLUG_TAKEN = 'Another campaign already uses this link. Try a different one.';
export const bannerText = (n: number) => `Fix ${n} ${n === 1 ? 'thing' : 'things'} to create the campaign.`;

/** The checks done before any request is sent. */
export function clientErrors(name: string): Errors {
  return name.trim() ? {} : { name: 'Enter a campaign name' };
}

/** The server's per-field messages, keeping only fields this form shows (so the banner count matches what is on screen). */
export function serverErrors(details: Record<string, string> | undefined): Errors {
  const out: Errors = {};
  for (const f of FIELDS) if (details?.[f]) out[f] = details[f];
  return out;
}

/** The first field, in form order, that has an error: it gets the focus. */
export const firstError = (e: Errors): Field | undefined => FIELDS.find((f) => e[f]);
