// The placeholders an automatic message may contain, in one place so Automatic messages (30), Birthdays (31), Follow-ups (28) and
// the hints elsewhere all say the same thing. The backend's own token for the business name is still `{{studio_name}}` (nothing in the
// specs or code shows it accepting `{{business_name}}`); the UI calls it "Business name". Flip `BUSINESS_NAME_TOKEN` if that changes.
export const BUSINESS_NAME_TOKEN = '{{studio_name}}';

export interface MessageToken {
  token: string;
  /** The chip's text. */
  label: string;
  /** The chip's tooltip. */
  hint: string;
  /** What the preview shows for it. */
  sample: string;
}

export const T_FIRST_NAME: MessageToken = { token: '{{lead_first_name}}', label: 'First name', hint: 'Customer’s first name', sample: 'Alex' };
export const T_FULL_NAME: MessageToken = { token: '{{lead_name}}', label: 'Full name', hint: 'Customer’s full name', sample: 'Alex Rivera' };
export const T_BUSINESS: MessageToken = { token: BUSINESS_NAME_TOKEN, label: 'Business name', hint: 'Your business name', sample: 'Your business' };
export const T_AMOUNT: MessageToken = { token: '{{amount}}', label: 'Amount', hint: 'Amount paid', sample: '25.00' };
export const T_RECEIPT: MessageToken = { token: '{{receipt_url}}', label: 'Receipt link', hint: 'Link to the receipt', sample: 'receipt link' };

/** Tokens per kind of message. */
export const PAYMENT_TOKENS = [T_FIRST_NAME, T_BUSINESS, T_AMOUNT, T_RECEIPT];
export const BIRTHDAY_TOKENS = [T_FIRST_NAME, T_BUSINESS];
export const FOLLOWUP_TOKENS = [T_FIRST_NAME, T_FULL_NAME, T_BUSINESS];

/** Sample values for a preview: the business's own name instead of "Your business". */
export function samplesFor(tokens: MessageToken[], businessName?: string): Record<string, string> {
  return Object.fromEntries(tokens.map((t) => [t.token, t.token === BUSINESS_NAME_TOKEN && businessName ? businessName : t.sample]));
}
