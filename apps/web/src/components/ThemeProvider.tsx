'use client';

// Admin UI appearance: theme mode (light/dark/glass-light/glass-dark) +
// accent color, picked from the account menu in AppShell.tsx.
//
// Mode and accent are stored as one combined string pair in both the DB
// (users.theme_mode/accent_color — see /auth/me and /auth/appearance) and
// localStorage, but modeled here as two independent axes (`isDark`,
// `isGlass`) plus the accent key, mirroring how `.dark`/`.glass` are applied
// as separate classes on <html> — see the inline FOUC-prevention script in
// app/layout.tsx, which reads the same localStorage keys before React
// mounts so there's no flash of the wrong theme.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { pickInk, withAlpha } from '@/lib/color';
import { getAccent, DEFAULT_ACCENT } from '@/lib/theme/accents';
import type { AccentColorKey, Me, ThemeMode } from '@/lib/types';

const THEME_MODE_KEY = 'studiox_theme_mode';
const ACCENT_KEY = 'studiox_accent';

interface ThemeContextValue {
  mode: ThemeMode;
  accent: AccentColorKey;
  isDark: boolean;
  isGlass: boolean;
  saving: boolean;
  setAppearance: (isDark: boolean, isGlass: boolean) => void;
  setAccent: (accent: AccentColorKey) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function modeOf(isDark: boolean, isGlass: boolean): ThemeMode {
  if (isDark && isGlass) return 'glass-dark';
  if (isDark) return 'dark';
  if (isGlass) return 'glass-light';
  return 'light';
}

function applyToDocument(mode: ThemeMode, accent: AccentColorKey) {
  const root = document.documentElement;
  const isDark = mode === 'dark' || mode === 'glass-dark';
  root.classList.toggle('dark', isDark);
  root.classList.toggle('glass', mode === 'glass-light' || mode === 'glass-dark');
  const def = getAccent(accent);
  const hex = isDark ? def.dark : def.light;
  root.style.setProperty('--accent', hex);
  root.style.setProperty('--accent-soft', withAlpha(hex, 0.12));
  root.style.setProperty('--accent-ink', pickInk(hex));
}

// `me` is the server-resolved account — the source of truth across
// devices. localStorage is only read first so the very first paint (before
// `me` is even available to this provider) already matches, avoiding a
// flash; once mounted, `me`'s value wins and overwrites localStorage.
export function ThemeProvider({ me, children }: { me: Me; children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(me.themeMode ?? 'light');
  const [accent, setAccentState] = useState<AccentColorKey>(me.accentColor ?? DEFAULT_ACCENT);
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    applyToDocument(mode, accent);
    // Only on mount — `me` is the server snapshot for this page load, and
    // further changes flow through setAppearance/setAccent below, not a
    // re-sync from props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function persist(nextMode: ThemeMode, nextAccent: AccentColorKey) {
    try {
      localStorage.setItem(THEME_MODE_KEY, nextMode);
      localStorage.setItem(ACCENT_KEY, nextAccent);
    } catch {
      // Best-effort only — the account-level save below is the one that
      // actually needs to succeed for this to persist across devices.
    }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaving(true);
    saveTimer.current = setTimeout(() => {
      api('/api/v1/auth/appearance', { method: 'POST', json: { themeMode: nextMode, accentColor: nextAccent } })
        .catch(() => {
          // Appearance is a low-stakes preference — a failed save just
          // means it falls back to localStorage-only until the next
          // change; not worth surfacing a toast for.
        })
        .finally(() => setSaving(false));
    }, 400);
  }

  const setAppearance = useCallback((isDark: boolean, isGlass: boolean) => {
    const next = modeOf(isDark, isGlass);
    setMode(next);
    applyToDocument(next, accent);
    persist(next, accent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accent]);

  const setAccent = useCallback((next: AccentColorKey) => {
    setAccentState(next);
    applyToDocument(mode, next);
    persist(mode, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const isDark = mode === 'dark' || mode === 'glass-dark';
  const isGlass = mode === 'glass-light' || mode === 'glass-dark';

  return (
    <ThemeContext.Provider value={{ mode, accent, isDark, isGlass, saving, setAppearance, setAccent }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
