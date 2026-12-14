// Usage: bun apps/web/scripts/table-check.mjs <paths…>   (WIDTHS=390,820 to override, BASE=<origin>)
// Fails when any table is wider than the box it sits in, at any width: tables must fit their card
// with no sideways scroll (docs/DESIGN.md, "Tables").
import { chromium } from 'playwright-core';

const widths = (process.env.WIDTHS ?? '360,390,430,600,768,820,1024,1180,1280,1440,1680')
  .split(',')
  .map(Number);
const base = process.env.BASE ?? 'http://localhost:3301';
const b = await chromium.launch();
let failed = 0;
for (const w of widths) {
  const p = await b.newPage({
    viewport: { width: w, height: 900 },
    isMobile: w < 1024,
    hasTouch: w < 1024,
  });
  for (const path of process.argv.slice(2)) {
    await p.goto(base + path, { waitUntil: 'networkidle', timeout: 120000 });
    const bad = await p.evaluate(() =>
      [...document.querySelectorAll('table')]
        .filter((t) => t.offsetParent)
        .map((t) => {
          const box = t.parentElement;
          const over = Math.round(t.getBoundingClientRect().width - box.clientWidth);
          const head = [...t.querySelectorAll('th')]
            .map((th) => th.textContent.trim())
            .filter(Boolean)
            .slice(0, 3)
            .join('/');
          return over > 0 ? `${head || 'table'} +${over}px` : null;
        })
        .filter(Boolean),
    );
    const page = await p.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (bad.length || page > 0) {
      failed++;
      console.log(`FAIL ${w} ${path}`, bad, page > 0 ? `page +${page}px` : '');
    }
  }
  await p.close();
}
await b.close();
console.log(failed ? `${failed} failures` : 'all tables fit');
process.exit(failed ? 1 : 0);
