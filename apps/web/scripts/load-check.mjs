// Page load times: median of RUNS cold-cache loads per page, one at a time.
// Usage: BASE=<origin> RUNS=5 OUT=<json> bun apps/web/scripts/load-check.mjs <paths…>
// Phone (390px, 4x CPU slowdown, Lighthouse slow 4G). Per page: LCP, when the last skeleton was
// gone ("data"), the load event, and what was downloaded before the load event.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';

const base = process.env.BASE ?? 'http://localhost:3301';
const runs = Number(process.env.RUNS ?? 5);
const browser = await chromium.launch();

async function once(path) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    window.__lcp = 0;
    window.__data = 0;
    new PerformanceObserver((l) => {
      window.__lcp = l.getEntries().at(-1)?.startTime ?? window.__lcp;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    // Last moment a visible skeleton was on the page.
    const tick = () => {
      const busy = [...document.querySelectorAll('[data-skeleton]')].some((e) => e.offsetParent);
      if (busy || !document.querySelector('main')) window.__data = performance.now();
      if (document.readyState !== 'complete' || busy) setTimeout(tick, 25);
    };
    tick();
  });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 200_000,
    uploadThroughput: 93_750,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  try {
    await p.goto(base + path, { waitUntil: 'load', timeout: 45_000 });
    await p.waitForTimeout(700);
    return await p.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const res = performance
        .getEntriesByType('resource')
        .filter((e) => e.startTime < nav.loadEventStart);
      const kb = (l) => l.reduce((n, e) => n + e.transferSize, 0) / 1024;
      return {
        ttfb: nav.responseStart,
        html: nav.responseEnd,
        lcp: window.__lcp,
        data: window.__data,
        load: nav.loadEventStart,
        htmlKb: kb([nav]),
        jsKb: kb(res.filter((e) => /\.js(\?|$)/.test(e.name))),
        allKb: kb([nav, ...res]),
      };
    });
  } catch {
    return null;
  } finally {
    await ctx.close();
  }
}

const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];
const out = {};
for (const path of process.argv.slice(2)) {
  const got = [];
  for (let i = 0; i < runs; i++) {
    const r = await once(path);
    if (r) got.push(r);
  }
  if (!got.length) {
    console.log(`ERR ${path}`);
    continue;
  }
  const m = Object.fromEntries(
    Object.keys(got[0]).map((k) => [k, Math.round(median(got.map((g) => g[k])))]),
  );
  out[path] = m;
  console.log(
    `lcp ${String(m.lcp).padStart(5)} data ${String(m.data).padStart(5)} load ${String(m.load).padStart(5)} html ${String(m.html).padStart(5)}ms ${String(m.htmlKb).padStart(4)}K js ${String(m.jsKb).padStart(4)}K all ${String(m.allKb).padStart(4)}K  ${path}`,
  );
}
await browser.close();
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 2));
