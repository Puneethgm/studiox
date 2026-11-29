// Add business: form model, validation and address helpers (no React; checked by model.check.ts).

export interface Draft {
  name: string;
  slug: string;
  slugEdited: boolean;
  contactEmail: string;
  country: string; // ISO code
  phone: string;
  brandColor: string;
  logoUrl: string; // pasted URL (an uploaded file lives in memory only)
  adminEmail: string;
  socialPlanner: boolean;
  managed: boolean;
  aiReplies: boolean;
}
export type FieldKey = 'name' | 'slug' | 'contactEmail' | 'phone' | 'brandColor' | 'logoUrl' | 'adminEmail';
export type Errors = Partial<Record<FieldKey, string>>;

export const EMPTY: Draft = {
  name: '', slug: '', slugEdited: false, contactEmail: '', country: 'SG', phone: '', brandColor: '#121318',
  logoUrl: '', adminEmail: '', socialPlanner: false, managed: true, aiReplies: true,
};
export const STEP_FIELDS: FieldKey[][] = [['name', 'slug', 'contactEmail', 'phone'], ['brandColor', 'logoUrl'], ['adminEmail'], []];

export const SLUG_RE = /^[a-z0-9-]{3,40}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const HEX_RE = /^#[0-9a-f]{6}$/i;

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

export function validate(d: Draft, taken: Set<string>): Errors {
  const e: Errors = {};
  if (!d.name.trim()) e.name = 'Enter the business name.';
  if (!SLUG_RE.test(d.slug)) e.slug = 'Use 3–40 lowercase letters, numbers or hyphens.';
  else if (taken.has(d.slug)) e.slug = 'That address is taken.';
  if (d.contactEmail && !EMAIL_RE.test(d.contactEmail)) e.contactEmail = 'Enter a valid email address.';
  // ponytail: digit-count check only; use libphonenumber-js for per-country rules if it's added to the repo.
  const digits = d.phone.replace(/\D/g, '');
  if (d.phone.trim() && (digits.length < 6 || digits.length > 14)) e.phone = 'Enter a valid phone number.';
  if (!HEX_RE.test(d.brandColor)) e.brandColor = 'Use a 6-digit hex colour, like #E07A5F.';
  if (d.logoUrl && !/^https:\/\/\S+$/.test(d.logoUrl)) e.logoUrl = 'Enter a full image URL starting with https://';
  if (!d.adminEmail.trim()) e.adminEmail = "Enter the first admin's email.";
  else if (!EMAIL_RE.test(d.adminEmail)) e.adminEmail = 'Enter a valid email address.';
  return e;
}

/** Two free variations of a taken address. */
export function suggest(slug: string, taken: Set<string>): string[] {
  const base = slug.slice(0, 36).replace(/-+$/, '') || 'business';
  return [`${base}-co`, `${base}-2`, `${base}-hq`, `${base}-3`, `${base}-4`].filter((s) => SLUG_RE.test(s) && !taken.has(s)).slice(0, 2);
}

