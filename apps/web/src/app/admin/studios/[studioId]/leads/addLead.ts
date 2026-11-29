// The Add lead sheet's own checks, kept apart so logic can be tested without React.
export interface LeadFormValues { name: string; phone: string; email: string; plan: string }

export function leadFormErrors(v: LeadFormValues): Partial<Record<keyof LeadFormValues, string>> {
  const out: Partial<Record<keyof LeadFormValues, string>> = {};
  if (!v.name.trim()) out.name = 'Enter a name';
  if (!v.phone.trim()) out.phone = 'Enter a phone number';
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) out.email = 'Enter a valid email';
  return out;
}
