import { Geist, Newsreader } from 'next/font/google';

// Marketing-site typefaces: Geist for text/UI, Newsreader for display headlines.
export const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
export const newsreader = Newsreader({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-serif',
  display: 'swap',
});

export const siteFontClass = `${geist.variable} ${newsreader.variable} font-site`;
