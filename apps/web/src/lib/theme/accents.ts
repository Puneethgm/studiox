// Named accent-color palette for the admin UI's appearance picker (account
// menu in AppShell.tsx). This is a platform-chrome preference — separate
// from a studio's own `brandColor` (business data set on the Studio record),
// which always wins inside that studio's pages (see AppShell's themeStyle).
//
// Keep `key` in sync with the DB CHECK constraint in
// 20261116010001_user_appearance_preference.sql and the Go
// ValidAccentColors map in apps/api/internal/identity/domain.go.
import type { AccentColorKey } from '@/lib/types';

export interface AccentDef {
  key: AccentColorKey;
  name: string;
  light: string; // hex used for the accent in light mode
  dark: string;  // hex used for the accent in dark mode
}

export const ACCENTS: AccentDef[] = [
  { key: 'ocean-blue',        name: 'Ocean Blue',        light: '#266df0', dark: '#4e8cfc' },
  { key: 'teal',               name: 'Teal',               light: '#0d9488', dark: '#2dd4bf' },
  { key: 'terracotta',         name: 'Terracotta',         light: '#c2410c', dark: '#fb923c' },
  { key: 'linear-violet',      name: 'Linear Violet',      light: '#7c3aed', dark: '#a78bfa' },
  { key: 'warm-paper-forest',  name: 'Warm Paper Forest',  light: '#166534', dark: '#4ade80' },
  { key: 'boutique-rose',      name: 'Boutique Rose',      light: '#e11d48', dark: '#fb7185' },
  { key: 'royal-navy',         name: 'Royal Navy',         light: '#1e3a8a', dark: '#60a5fa' },
  { key: 'burgundy',           name: 'Burgundy',           light: '#881337', dark: '#f43f5e' },
  { key: 'mustard-gold',       name: 'Mustard Gold',       light: '#b45309', dark: '#fbbf24' },
  { key: 'plum',               name: 'Plum',               light: '#86198f', dark: '#e879f9' },
  { key: 'copper',             name: 'Copper',              light: '#9a3412', dark: '#fdba74' },
  { key: 'moss-olive',         name: 'Moss Olive',         light: '#4d7c0f', dark: '#a3e635' },
  { key: 'neon-green',         name: 'Neon Green',         light: '#15803d', dark: '#86efac' },
  { key: 'monochrome',         name: 'Monochrome',         light: '#27272a', dark: '#e4e4e7' },
];

export const DEFAULT_ACCENT: AccentColorKey = 'ocean-blue';

export function getAccent(key: string | undefined | null): AccentDef {
  return ACCENTS.find((a) => a.key === key) ?? ACCENTS.find((a) => a.key === DEFAULT_ACCENT)!;
}
