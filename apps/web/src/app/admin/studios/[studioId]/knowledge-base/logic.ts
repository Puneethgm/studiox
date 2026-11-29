// Pure rules for the Knowledge base screen (no React, no server calls), so they can be checked on their own: logic.check.ts.

export interface KBFile { name: string; url: string; text: string; platform: string }

// ───────── Topics (the API field is still called `platform`; its values are a backend contract) ─────────

export const GENERAL = 'all';
/** The only topics the backend knows besides General. They are fitness-specific: the Studio has no business type to hide them by (see the report). */
export const FITNESS_TOPICS = [
  { value: 'fitness_gym', label: 'Fitness and gym' }, { value: 'yoga', label: 'Yoga' }, { value: 'crossfit', label: 'CrossFit' },
  { value: 'pilates', label: 'Pilates' }, { value: 'dance', label: 'Dance' }, { value: 'martial_arts', label: 'Martial arts' },
  { value: 'nutrition', label: 'Nutrition' }, { value: 'recovery', label: 'Recovery' },
];
const KNOWN = new Set([GENERAL, ...FITNESS_TOPICS.map((t) => t.value)]);
/** What the select shows for a stored value: anything that isn't a topic (a channel id such as whatsapp_meta, a typo, nothing) reads as General. */
export const topicValue = (v: string | undefined): string => (v && KNOWN.has(v) ? v : GENERAL);

// ───────── Documents ─────────

export const MAX_BYTES = 20 * 1024 * 1024; // the upload endpoint's own limit is unknown: 20 MB until the backend says otherwise
export const DOC_EXT = ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'csv', 'md', 'json'];
export const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp'];
export const ACCEPT = [...DOC_EXT, ...IMAGE_EXT].map((e) => `.${e}`).join(',');

export const extOf = (name: string): string => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');
export const isImage = (name: string): boolean => IMAGE_EXT.includes(extOf(name));

export type FileKind = 'pdf' | 'word' | 'sheet' | 'slides' | 'image' | 'json' | 'text';
export function fileKind(name: string): FileKind {
  const e = extOf(name);
  if (e === 'pdf') return 'pdf';
  if (e === 'docx' || e === 'doc') return 'word';
  if (e === 'xlsx' || e === 'xls' || e === 'csv') return 'sheet';
  if (e === 'pptx' || e === 'ppt') return 'slides';
  if (IMAGE_EXT.includes(e)) return 'image';
  if (e === 'json') return 'json';
  return 'text';
}

/** Why this file can't be added, or null. (Only the types the server really reads are offered: .doc, .ppt and .xls are not.) */
export function checkFile(f: { name: string; size: number }): string | null {
  if (!DOC_EXT.includes(extOf(f.name)) && !IMAGE_EXT.includes(extOf(f.name))) return `${f.name} isn’t a type we can read. Use PDF, Word, PowerPoint, Excel, text, CSV, Markdown, JSON or an image.`;
  if (f.size > MAX_BYTES) return `${f.name} is larger than 20 MB.`;
  if (f.size === 0) return `${f.name} is empty.`;
  return null;
}

export const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
export const hasName = (list: { name: string }[], name: string): boolean => list.some((x) => sameName(x.name, name));

/** A link worth showing: the demo's stored files use "#". */
export const isRealUrl = (url: string | undefined): boolean => !!url && !url.startsWith('#');

export const wordCount = (text: string): number => { const t = text.trim(); return t ? t.split(/\s+/).length : 0; };
export const wordsLabel = (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'word' : 'words'}`;

// ───────── Relearn interval (the API stores minutes; the screen shows hours or days) ─────────

export type Unit = 'hours' | 'days';
export const UNIT_MIN: Record<Unit, number> = { hours: 60, days: 1440 };
/** The old screen's own limits (hours 1–720, minutes 30–43200): 30 minutes to 30 days. The backend's real bounds are unverified. */
export const MIN_INTERVAL = 30;
export const MAX_INTERVAL = 43200;
export const DEFAULT_INTERVAL = 240;
export const INTERVAL_RANGE_MESSAGE = 'Use between 30 minutes and 30 days.';

const trim4 = (n: number) => String(Number(n.toFixed(4)));

export function intervalFromMinutes(min: number): { value: string; unit: Unit } {
  return min >= 1440 && min % 1440 === 0 ? { value: String(min / 1440), unit: 'days' } : { value: trim4(min / 60), unit: 'hours' };
}
/** The typed value in minutes, or null when it is blank or not a number. */
export function intervalMinutes(value: string, unit: Unit): number | null {
  const s = value.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * UNIT_MIN[unit]) : null;
}
/** Switching the unit keeps the same length of time: 4 hours becomes 0.1667 days, 2 days becomes 48 hours. Blank or invalid text stays as typed. */
export function convertInterval(value: string, from: Unit, to: Unit): string {
  const min = intervalMinutes(value, from);
  return min === null ? value : trim4(min / UNIT_MIN[to]);
}
export function intervalError(value: string, unit: Unit): string | null {
  if (!value.trim()) return 'Enter how long to wait.';
  const m = intervalMinutes(value, unit);
  if (m === null) return 'Enter a number.';
  return m < MIN_INTERVAL || m > MAX_INTERVAL ? INTERVAL_RANGE_MESSAGE : null;
}

// ───────── Errors ─────────

const BY_STATUS: Record<number, string> = {
  401: 'Your session has expired. Sign in again.',
  403: 'You don’t have permission to do this.',
  404: 'That item doesn’t exist any more.',
  413: 'That file is too large.',
  429: 'Too many requests. Wait a moment and try again.',
};
/** Plain words for whatever came back: "HTTP 500" and "fetch failed" never reach the screen. */
export function friendlyError(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  const raw = typeof e === 'string' ? e : e instanceof Error ? e.message : '';
  const code = raw.match(/^(?:HTTP |API [^:]*: )(\d{3})$/)?.[1];
  if (code) {
    const n = Number(code);
    return BY_STATUS[n] ?? (n >= 500 ? 'Something went wrong on our side. Try again.' : 'Check what you entered and try again.');
  }
  if (/fetch failed|failed to fetch|network|ECONNREFUSED|ENOTFOUND|socket/i.test(raw)) return 'Couldn’t reach the server. Check your connection and try again.';
  return raw.trim() || fallback;
}

// ───────── Test chat: a reply may carry a markdown table ─────────

export type Segment =
  | { kind: 'text'; content: string }
  | { kind: 'table'; headers: string[]; rows: string[][] };

/** Replies are asked to use markdown pipe tables for schedules (buildPrompt in the API). This screen is the one place that can draw them. */
export function parseMarkdownish(text: string): Segment[] {
  const lines = text.split('\n');
  const segments: Segment[] = [];
  let buffer: string[] = [];
  const flushText = () => {
    const content = buffer.join('\n').trim();
    if (content) segments.push({ kind: 'text', content });
    buffer = [];
  };
  const isTableRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
  const isSeparatorRow = (line: string) => /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-');
  const splitRow = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const next = lines[i + 1];
    if (isTableRow(line) && next !== undefined && isSeparatorRow(next)) {
      flushText();
      const headers = splitRow(line);
      let j = i + 2;
      const rows: string[][] = [];
      while (lines[j] !== undefined && isTableRow(lines[j]!)) { rows.push(splitRow(lines[j]!)); j++; }
      segments.push({ kind: 'table', headers, rows });
      i = j - 1;
    } else buffer.push(line);
  }
  flushText();
  return segments;
}
