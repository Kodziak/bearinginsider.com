// Renders the Bearing icons: a graphite tile with the bright pine needle, readable on light and dark
// tab bars. Writes app/favicon.ico (16/32/48), app/apple-icon.png (180, iOS rounds it) and
// public/icon-192.png / icon-512.png (maskable, needle inside the safe zone). app/icon.svg is the
// same drawing at 32. Needs the dev dependency playwright-core and python3 with Pillow for the .ico.
//   bun apps/web/scripts/gen-icons.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const web = new URL('..', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'bearing-icons-'));
const needle = (k) =>
  `<g transform="translate(16 16) scale(${k}) translate(-16 -16) rotate(35 16 16)"><path d="M16 4.5 22 16H10z" fill="#43b993"/><path d="M10 16h12L16 27.5z" fill="#43b993" fill-opacity=".45"/></g>`;
const tile = (rx, k) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="${rx}" fill="#141517"/>${needle(k)}</svg>`;
const jobs = [
  [join(tmp, 'fav-16.png'), 16, tile(5, 1.24)],
  [join(tmp, 'fav-32.png'), 32, tile(8, 1.14)],
  [join(tmp, 'fav-48.png'), 48, tile(12, 1.14)],
  [`${web}src/app/apple-icon.png`, 180, tile(0, 0.78)],
  [`${web}public/icon-192.png`, 192, tile(0, 0.66)],
  [`${web}public/icon-512.png`, 512, tile(0, 0.66)],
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
