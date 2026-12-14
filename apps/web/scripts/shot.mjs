// Usage: bun apps/web/scripts/shot.mjs <width> <path> <out.png> [1=full page|0]  (CLICK=<selector> to click first, REDUCED=1 for prefers-reduced-motion, BASE=<origin>)
// usage: bun /tmp/shot/shot.mjs <width> <path> <out.png> [fullPage=1]
import { chromium } from 'playwright-core';
const [w, path, out, full = '1'] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({
  viewport: { width: +w, height: 900 },
  deviceScaleFactor: 1,
  isMobile: +w < 1024,
  hasTouch: +w < 1024,
  reducedMotion: process.env.REDUCED ? 'reduce' : 'no-preference',
});
await p.goto((process.env.BASE ?? 'http://localhost:3301') + path, {
  waitUntil: 'networkidle',
  timeout: 90000,
});
await p.waitForTimeout(800);
if (process.env.CLICK) {
  await p.click(process.env.CLICK);
  await p.waitForTimeout(400);
}
const o = await p.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  const off = [...document.querySelectorAll('body *')]
    .filter((e) => {
      const r = e.getBoundingClientRect();
      return (
        r.width &&
        r.right > vw + 1 &&
        !e.closest('.overflow-x-auto,[class*=overflow-x-auto],dialog')
      );
    })
    .slice(0, 5)
    .map((e) => e.tagName + '.' + String(e.className).slice(0, 60));
  return { vw, sw: document.documentElement.scrollWidth, off };
});
console.log(JSON.stringify(o));
await p.screenshot({ path: out, fullPage: full === '1' });
await b.close();
