'use client';

// Admin UI appearance: accent color only, picked from the account menu in
// AppShell.tsx. The app is white only now (ported from the
// web-developer-handoff design) — there is no dark or glass theme, and
// nothing adds the `dark`/`glass` class to <html> anymore.
//
// `isDark`/`isGlass` stay on the context (always `false`) purely so the
// handful of pages that still branch on them (InboxLive.tsx,
// ContactDetailsPanel.tsx) keep compiling without a rewrite here — they
// always take their non-glass branch now, which is the correct behavior
// for the white-only design. Clean those branches up when those pages get
// ported.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { pickInk, withAlpha } from '@/lib/color';
import { getAccent, DEFAULT_ACCENT } from '@/lib/theme/accents';
import type { AccentColorKey, Me } from '@/lib/types';

const ACCENT_KEY = 'studiox_accent';

interface ThemeContextValue {
  accent: AccentColorKey;
  isDark: boolean;
  isGlass: boolean;
  saving: boolean;
  setAccent: (accent: AccentColorKey) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyToDocument(accent: AccentColorKey) {
  const root = document.documentElement;
  const hex = getAccent(accent).light;
  root.style.setProperty('--accent', hex);
  root.style.setProperty('--accent-soft', withAlpha(hex, 0.12));
  root.style.setProperty('--accent-ink', pickInk(hex));
}

// `me` is the server-resolved account — the source of truth across
// devices. localStorage is only read first so the very first paint (before
// `me` is even available to this provider) already matches, avoiding a
// flash; once mounted, `me`'s value wins and overwrites localStorage.
export function ThemeProvider({ me, children }: { me: Me; children: ReactNode }) {
  const [accent, setAccentState] = useState<AccentColorKey>(me.accentColor ?? DEFAULT_ACCENT);
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    applyToDocument(accent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setAccent = useCallback((next: AccentColorKey) => {
    setAccentState(next);
    applyToDocument(next);
    try {
      localStorage.setItem(ACCENT_KEY, next);
    } catch {
      // Best-effort only — the account-level save below is the one that
      // actually needs to succeed for this to persist across devices.
    }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaving(true);
    saveTimer.current = setTimeout(() => {
      api('/api/v1/auth/appearance', { method: 'POST', json: { themeMode: 'light', accentColor: next } })
        .catch(() => {
          // Appearance is a low-stakes preference — a failed save just
          // means it falls back to localStorage-only until the next change.
        })
        .finally(() => setSaving(false));
    }, 400);
  }, []);

  return (
    <ThemeContext.Provider value={{ accent, isDark: false, isGlass: false, saving, setAccent }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
