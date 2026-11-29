// Regenerates every logo asset from the master geometry inside 1herosocial-brand-identity.html.
// Usage: node branding/export-assets.mjs   (PNG/ICO need Chrome: set CHROME=/path/to/chrome if not auto-found)
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';

const DIR = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(DIR, '1herosocial-brand-identity.html'), 'utf8');
const KIT = new Function(html.match(/<script id="kit">([\s\S]*?)<\/script>/)[1] + ';return KIT')();
const A = join(DIR, 'assets');

const svg = (cn, kind, theme, px) => {
  let s = KIT.logo(cn, kind, theme);
  if (px) s = s.replace('<svg ', `<svg width="${px}" height="${px}" `);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${s}\n`;
};
const out = (rel, data) => { const p = join(A, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); console.log('  ' + rel); };

// ---- SVG ----
for (const t of ['light', 'dark']) {
  out(`logo/1herosocial-logo-horizontal-${t}.svg`, svg('keystone', 'horizontal', t));
  out(`logo/1herosocial-logo-stacked-${t}.svg`, svg('keystone', 'stacked', t));
  out(`logo/1herosocial-logo-compact-${t}.svg`, svg('keystone', 'compact', t));
}
for (const t of ['black', 'white']) {
  out(`logo/1herosocial-logo-mono-${t}.svg`, svg('keystone', 'horizontal', t));
  out(`logo/1herosocial-logo-stacked-mono-${t}.svg`, svg('keystone', 'stacked', t));
}
for (const t of ['light', 'dark', 'black', 'white']) {
  out(`mark/1herosocial-mark-${t}.svg`, svg('keystone', 'mark', t));
  out(`wordmark/1herosocial-wordmark-${t}.svg`, svg('keystone', 'wordmark', t));
}
out('icons/favicon.svg', svg('keystone', 'favicon', 'dark'));
out('icons/app-icon.svg', svg('keystone', 'tile', 'dark'));
out('icons/app-icon-pulse.svg', svg('keystone', 'tile', 'pulse'));
out('icons/app-icon-light.svg', svg('keystone', 'tile', 'light'));
out('icons/avatar.svg', svg('keystone', 'avatar', 'dark'));
for (const c of ['signal', 'exchange', 'keystone']) {
  out(`concepts/${c}-mark.svg`, svg(c, 'mark', 'light'));
  out(`concepts/${c}-horizontal-light.svg`, svg(c, 'horizontal', 'light'));
  out(`concepts/${c}-horizontal-dark.svg`, svg(c, 'horizontal', 'dark'));
}

// ---- PNG + ICO (via headless Chrome) ----
const cands = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const pw = join(homedir(), 'Library/Caches/ms-playwright');
if (existsSync(pw)) for (const d of readdirSync(pw).filter(d => d.startsWith('chromium_headless_shell')).sort().reverse())
  for (const sub of readdirSync(join(pw, d))) cands.push(join(pw, d, sub, 'chrome-headless-shell'));
const chrome = cands.find(p => p && existsSync(p));
if (!chrome) { console.log('\nNo Chrome found: skipped PNG/ICO. Set CHROME=/path/to/chrome and re-run.'); process.exit(0); }

const tmp = join(tmpdir(), 'hs-export'); mkdirSync(tmp, { recursive: true });
const png = (rel, cn, kind, theme, size) => {
  const page = join(tmp, 'p.html');
  writeFileSync(page, `<html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px">${KIT.logo(cn, kind, theme).replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`);
  const dest = join(A, rel); mkdirSync(dirname(dest), { recursive: true });
  execFileSync(chrome, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000',
    `--window-size=${size},${size}`, `--screenshot=${dest}`, 'file://' + page], { stdio: 'ignore' });
  console.log('  ' + rel); return readFileSync(dest);
};
const fav = [16, 32, 48].map(s => [s, png(`icons/favicon-${s}.png`, 'keystone', 'favicon', 'dark', s)]);
for (const s of [180, 192, 512, 1024]) png(`icons/app-icon-${s}.png`, 'keystone', 'tile', 'dark', s);
png('icons/avatar-400.png', 'keystone', 'avatar', 'dark', 400);
png('mark/1herosocial-mark-light-512.png', 'keystone', 'mark', 'light', 512);
png('mark/1herosocial-mark-dark-512.png', 'keystone', 'mark', 'dark', 512);

// ICO with embedded PNGs
const head = Buffer.alloc(6 + 16 * fav.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(fav.length, 4);
let off = head.length;
fav.forEach(([s, b], i) => { const o = 6 + i * 16; head.writeUInt8(s, o); head.writeUInt8(s, o + 1); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(off, o + 12); off += b.length; });
out('icons/favicon.ico', Buffer.concat([head, ...fav.map(f => f[1])]));
rmSync(tmp, { recursive: true, force: true });
