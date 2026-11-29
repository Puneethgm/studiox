import type { ComboItem } from '@/components/ui/Combobox';

let all: string[] | undefined;

/** Every IANA zone the browser knows (about 400), plus UTC and the saved value, which `Intl` may leave out. No tiles: they're not names. */
export function timeZoneItems(current: string): ComboItem[] {
  all ??= ((Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? []);
  return [...new Set([...all, 'UTC', current].filter(Boolean))].sort().map((z) => ({ id: z, label: z, tile: false }));
}

/** "00:00" … "23:45" in 15-minute steps, plus `extra` (a saved time off the grid, like the old default 23:59), in order. */
export function timeOptions(...extra: string[]): string[] {
  const steps = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);
  return [...new Set([...steps, ...extra.filter(Boolean)])].sort();
}
