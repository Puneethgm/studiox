// The product's name and identity, behind one switch. Front end only: the API, its field names (such as
// `managedBy1Hero`) and every URL path stay the same.
//
//   InfAIraSocial = true    the website and the whole app are InfAIraSocial
//   InfAIraSocial = false   everything is 1herosocial, exactly as before
//
// Change the one line below, then restart the dev server (or rebuild for production). The dev server's reload isn't
// enough: it can keep showing pages it built with the old value.
// For any new text that names the product, use PRODUCT instead of writing the name.
export const InfAIraSocial: boolean = false;

export interface Product {
  /** In running text and titles. */
  name: string;
  /** In the Privacy Policy, the Terms and email subjects. */
  legalName: string;
  /** The web address, without https://. */
  domain: string;
  /** The website printed on the Privacy page. */
  website: string;
  supportEmail: string;
  /** In downloaded file names and demo-data addresses. */
  slug: string;
  /** The letter on the collapsed sidebar's square. */
  monogram: string;
  /** The wordmark as an image file (for places that need a file, not the drawn component). The SVG; a .webp and a .png of the same name sit beside it as fallbacks. */
  logoFile: string;
  favicon: string;
  /** The icon a phone uses when the site is saved to its home screen. */
  appleIcon: string;
  /** Where the pitch page's demo, partner and early-access emails go. */
  salesEmail: string;
  /** The footer's "Follow along" links. Left out: the column is hidden. */
  socials?: { Instagram: string; Facebook: string; TikTok: string; X: string };
  company: {
    name: string;
    shortName: string;
    /** Placed before "technology company" and "customer messaging software". Empty: left out. */
    country: string;
    // The About page and the footer show each of these only when it is filled in.
    incorporated?: { value: string; note: string };
    address?: { line: string; line2: string; short: string; footer: [string, string]; map: string; hours: string };
    phone?: { shown: string; dial: string };
  };
}

const ONE_HERO_SOCIAL: Product = {
  name: '1herosocial',
  legalName: '1HeroSocial',
  domain: '1herosocial.ai',
  website: 'https://1herosocial.com',
  supportEmail: '1herosocialai@gmail.com',
  slug: '1herosocial',
  monogram: '1',
  logoFile: '/logo-script.svg',
  favicon: '/favicon.ico',
  appleIcon: '/logo.png',
  salesEmail: 'a.shaikfawaz@gmail.com',
  socials: {
    Instagram: '#',
    Facebook: 'https://www.facebook.com/share/1DC9m6HpZ8/?mibextid=wwXIfr',
    TikTok: 'https://www.tiktok.com/@bft_tamanjurong?_r=1&_t=ZS-96tiNHuE5UC',
    X: '#',
  },
  company: {
    name: '1 Hero Club Pte. Ltd.',
    shortName: '1 Hero Club',
    country: 'Singapore',
    incorporated: { value: '20 June 2025 · Singapore', note: 'Exempt Private Company Limited by Shares' },
    address: {
      line: '461 Ang Mo Kio Avenue 2',
      line2: 'Horizon Gardens, Singapore 567886',
      short: '461 Ang Mo Kio Ave 2, Singapore',
      footer: ['461 Ang Mo Kio Ave 2,', 'Singapore 567886'],
      map: 'https://maps.google.com/?q=461+Ang+Mo+Kio+Avenue+2,+Singapore+567886',
      hours: 'Mon – Fri, 9am – 6pm SGT',
    },
    phone: { shown: '+65 8227 4100', dial: '+6582274100' },
  },
};

// Exported directly (not just via PRODUCT) so a specific page can use InfAIra Social's identity without
// flipping the InfAIraSocial toggle above — e.g. /login, the landing page, /pricing, /about currently do this.
export const INFAIRA_SOCIAL_PRODUCT: Product = {
  name: 'InfAIraSocial',
  legalName: 'InfAIraSocial',
  domain: 'infairasocial.ai',
  website: 'https://infairasocial.ai',
  supportEmail: 'support@infairasocial.ai',
  slug: 'infairasocial',
  monogram: 'I',
  logoFile: '/logo-script-infairasocial.svg',
  favicon: '/web-app-manifest-192x192.png', // the InfAIra mark, already used by "Powered by InfAIra"
  appleIcon: '/web-app-manifest-192x192.png',
  salesEmail: 'support@infairasocial.ai',
  socials: undefined, // add InfAIraSocial's own profiles to show "Follow along"
  company: {
    name: 'InfAIra',
    shortName: 'InfAIra',
    country: '',
    // Not known yet, so not shown: another company's registration, address and phone must not appear as InfAIra's.
    // Fill these in (the shape is in ONE_HERO_SOCIAL above) and they appear on the About page and in the footer.
    incorporated: undefined,
    address: undefined,
    phone: undefined,
  },
};

export const PRODUCT: Product = InfAIraSocial ? INFAIRA_SOCIAL_PRODUCT : ONE_HERO_SOCIAL;
