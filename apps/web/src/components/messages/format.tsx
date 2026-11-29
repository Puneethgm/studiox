import { createElement, type ReactNode } from 'react';

/** Replace every known `{{token}}` with its sample. Unknown tokens are left as typed, so a typo stays visible. */
export function fillTokens(text: string, samples: Record<string, string>): string {
  return text.replace(/\{\{\s*[a-z_]+\s*\}\}/gi, (m) => samples[m.replace(/\s+/g, '')] ?? m);
}

/**
 * WhatsApp-style formatting as React nodes (never HTML): `*bold*` and `_italic_`. A marker must hug its text (no space inside
 * next to the marker), like WhatsApp, so "5 * 3 * 2" is left alone.
 */
export function renderFormatted(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*[^\s*](?:[^*\n]*[^\s*])?\*|_[^\s_](?:[^_\n]*[^\s_])?_)/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const body = m[0].slice(1, -1);
    out.push(createElement(m[0].startsWith('*') ? 'strong' : 'em', { key: i++ }, body)); // createElement, so the check can run under tsx
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
