// Usage: bun apps/web/scripts/responsive-check.mjs /path1 /path2 ...  Checks 390/820/1180/1440 for sideways overflow.
import { chromium } from 'playwright-core';
const paths = process.argv.slice(2);
const b = await chromium.launch();
for (const w of [390, 820, 1180, 1440]) {
  const ctx = await b.newContext({
    viewport: { width: w, height: 900 },
    isMobile: w < 1024,
    hasTouch: w < 1024,
  });
  const p = await ctx.newPage();
  for (const path of paths) {
    try {
      await p.goto((process.env.BASE ?? 'http://localhost:3301') + path, {
        waitUntil: 'networkidle',
        timeout: 90000,
      });
      const o = await p.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const off = [...document.querySelectorAll('main *, header *, footer *')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            if (!r.width || r.right <= vw + 1) return false;
            let a = e.parentElement;
            while (a) {
              const ox = getComputedStyle(a).overflowX;
              if (ox === 'auto' || ox === 'hidden' || ox === 'scroll' || ox === 'clip')
                return false;
              a = a.parentElement;
            }
            return true;
          })
          .slice(0, 3)
          .map((e) => e.tagName + ':' + (e.textContent || '').trim().slice(0, 40));
        return { sw: document.documentElement.scrollWidth, vw, off };
      });
      const bad = o.sw > o.vw || o.off.length;
      console.log(`${bad ? 'FAIL' : 'ok  '} ${w} ${path} sw=${o.sw} ${o.off.join(' | ')}`);
    } catch (e) {
      console.log(`ERR  ${w} ${path} ${e.message.slice(0, 80)}`);
    }
  }
  await ctx.close();
}
await b.close();
