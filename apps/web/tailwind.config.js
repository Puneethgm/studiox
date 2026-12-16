// ── 1herosocial design system  ──────────────────────────────
// One warm-neutral "ink" scale built on the website's ink #121318 / paper #FCF9F7. Tailwind's zinc, slate,
// gray and neutral all resolve to it, so every admin screen (≈4,000 class usages) shares the website's greys.
const ink = {
  50: '#FAF9F7', 100: '#F3F1EE', 200: '#E8E5E0', 300: '#D5D1CA', 400: '#A6A29B', 500: '#77736D',
  600: '#57544F', 700: '#3E3C39', 800: '#27262A', 900: '#17171B', 950: '#0C0C0E',
};
// Accent family = the website's lavender #B8CAF5; violet/purple/indigo/fuchsia map here (no off-brand purples).
// Light shades (50–300) are the soft lavender tints; 400+ (used for solid buttons, active tabs and accent text)
// collapse into ink so every solid action reads as the one primary colour.
const lavender = {
  50: '#F4F7FE', 100: '#E8EEFC', 200: '#D4DFFA', 300: '#B8CAF5', 400: '#5D6478', 500: '#2A2C35',
  600: '#17171B', 700: '#121318', 800: '#0C0C0E', 900: '#0C0C0E', 950: '#0C0C0E',
};

/** @type {import('tailwindcss').Config} */
module.exports = {
  // The app is white only. Keep this: without it Tailwind's default would switch the leftover `dark:` classes on for every
  // computer set to dark. Nothing adds the `dark` class, so they never apply.
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        // Geist everywhere (variables set on <html> in app/layout.tsx via components/site/fonts.ts).
        sans: ['var(--font-geist)', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
        // Marketing site (src/components/site/fonts.ts sets the variables).
        site: ['var(--font-geist)', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['var(--font-serif)', 'ui-serif', 'Georgia', 'serif'],
      },
      // Calm type: the old UI leaned on font-black (900) everywhere; cap the heavy weights at semibold.
      fontWeight: { extrabold: '600', black: '600' },
      colors: {
        zinc: ink, slate: ink, gray: ink, neutral: ink,
        violet: lavender, purple: lavender, indigo: lavender, fuchsia: lavender,
        // Teal/cyan were only used for a few primary buttons and tints; fold them into the neutral system.
        teal: ink, cyan: ink,
        // Marketing site palette: ink + paper, pastel panel tints, one rose accent.
        site: {
          ink: '#121318',
          paper: '#FCF9F7',
          ink2: '#030302',
          skyTop: '#9ED4EF',
          skyBottom: '#D1EEF9',
          lavender: '#B8CAF5',
          green: '#9BD8A9',
          yellow: '#FDE99B',
          coral: '#F9C3A8',
          rose: '#F6B9CD',
          sky: '#D3E3F8',
          mint: '#CFEBD6',
          peach: '#FAD9C5',
          butter: '#F8E9AE',
          blush: '#FBD6E0',
          sand: '#EFE7D9',
          pulse: '#F2366B',
          // Landing-page accent (burnt orange): buttons, highlights and tints. `lt` is for text on dark panels,
          // `dk` for text on a pale accent tint. Text on `accent` itself is white.
          accent: { DEFAULT: '#C2410C', lt: '#FB923C', dk: '#7C2D0A' },
          // The fuller shades for bars, rings and segments (the soft tints above are for pills). Text on them is ink.
          fill: { sky: '#BBD3F5', mint: '#9BD8A9', butter: '#F4DC86', rose: '#F2B2C4', sand: '#E5D9C3' },
        },
        // Platform brand = ink (primary actions are black pills, like the website). Studios still override
        // their public pages via --studio-brand — see src/components/StudioBrand.tsx.
        brand: {
          50:      ink[50],
          100:     ink[100],
          200:     ink[200],
          300:     ink[300],
          400:     ink[600],
          500:     '#121318',
          primary: '#121318',
          600:     '#030302',
          700:     '#030302',
          dark:    '#030302',
          800:     '#030302',
          900:     '#030302',
        },
      },
      boxShadow: {
        // Same family as the website's .site-shadow-block, scaled for dense UI.
        card:        '0 1px 2px rgba(0,0,0,.04), 0 4px 12px rgba(0,0,0,.04)',
        'card-hover':'0 2px 4px rgba(0,0,0,.05), 0 12px 28px rgba(0,0,0,.08)',
        'liquid':    '0 20px 40px -15px rgba(0, 0, 0, 0.1), 0 15px 25px -10px rgba(0, 0, 0, 0.05)',
      },
      borderRadius: {
        '2xl': '1rem',
        '3xl': '1.5rem',
        '4xl': '2rem',
        '5xl': '2.5rem',
        '6xl': '3rem',
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(135deg, #121318 0%, #2A2B30 100%)',
        'brand-gradient-soft': 'linear-gradient(135deg, #F3F1EE 0%, #E8E5E0 100%)',
        'liquid-gradient': 'linear-gradient(135deg, rgba(184, 202, 245, 0.18) 0%, rgba(211, 227, 248, 0.18) 100%)',
      },
    },
  },
  plugins: [],
};
