// Contact details and published promises that several public pages repeat (footer, About, Pricing, Onboarding, Pitch, Privacy, Terms and the
// delete-account help page). One place, so changing the address or a promise changes it everywhere. The values are the company's to confirm.

import { PRODUCT } from '../config/InfAIraSocial';

/** The platform support address. */
export const SUPPORT_EMAIL = PRODUCT.supportEmail;

/** How soon a support email gets its first reply (About page and the delete-account help page). */
export const SUPPORT_REPLY_TIME = 'within 1 business day';

/** How soon a formal data request (access, correction, deletion) gets a response (Privacy page and the delete-account help page). */
export const DATA_REQUEST_DEADLINE = 'within 30 days';
