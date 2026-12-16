// Renders the icons: a graphite tile with the needle swirl in paper, readable on light and dark tab
// bars. Writes app/icon.svg and app/favicon.ico (16/32/48) with the five-needle version, and
// app/apple-icon.png (180, iOS rounds it) and public/icon-192.png / icon-512.png (maskable, swirl
// inside the safe zone) with all seven. Needs the dev dependency playwright-core and python3 with
// Pillow for the .ico.
//   bun apps/web/scripts/gen-icons.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import {
  MARK_HEADS,
  MARK_SMALL_HEADS,
  MARK_SMALL_TAILS,
  MARK_TAIL_OPACITY,
  MARK_TAILS,
} from '../src/lib/brand-mark.ts';

const web = new URL('..', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'bearing-icons-'));
// `share` is how much of the tile the 94-unit drawing takes.
const tile = (rx, share, heads, tails) => {
  const k = (32 * share) / 94;
  const at = 16 - 50 * k;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="${rx}" fill="#141517"/><g transform="translate(${at.toFixed(3)} ${at.toFixed(3)}) scale(${k.toFixed(4)})" fill="#f6f5f2"><path d="${heads}"/><path d="${tails}" opacity="${MARK_TAIL_OPACITY}"/></g></svg>`;
};
const small = (rx) => tile(rx, 0.86, MARK_SMALL_HEADS, MARK_SMALL_TAILS);
const full = (share) => tile(0, share, MARK_HEADS, MARK_TAILS);
writeFileSync(`${web}src/app/icon.svg`, `${small(8)}\n`);
const jobs = [
  [join(tmp, 'fav-16.png'), 16, small(5)],
  [join(tmp, 'fav-32.png'), 32, small(8)],
  [join(tmp, 'fav-48.png'), 48, small(8)],
  [`${web}src/app/apple-icon.png`, 180, full(0.72)],
  [`${web}public/icon-192.png`, 192, full(0.62)],
  [`${web}public/icon-512.png`, 512, full(0.62)],
];
const b = await chromium.launch();
for (const [path, s, svg] of jobs) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(
    `<body style="margin:0">${svg.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body>`,
  );
  await p.screenshot({ path, omitBackground: true });
  await p.close();
}
await b.close();
execFileSync('python3', [
  '-c',
  `from PIL import Image
ims=[Image.open('${tmp}/fav-%d.png'%s).convert('RGBA') for s in (16,32,48)]
ims[2].save('${web}src/app/favicon.ico', sizes=[(16,16),(32,32),(48,48)], append_images=ims[:2])`,
]);
