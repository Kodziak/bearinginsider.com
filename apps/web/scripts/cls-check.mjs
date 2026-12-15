// Layout shift and loading audit under throttled networks.
// Usage: bun apps/web/scripts/cls-check.mjs <paths…>
//   BASE=<origin> (default http://localhost:3301)  WIDTHS=390,820,1180,1440
//   NETS=slow3g,3g,4g,lte,5g,wifi  PAR=4 (parallel pages)  OUT=<json file>
// Each run: fresh context (cold cache), CDP network + CPU throttling (4x below 1024px), then
// records every layout-shift entry with the elements that moved, LCP, and when the first real
// data (a table row or a KPI value) appeared. CLS here is the plain sum over the whole load, which
// is stricter than the windowed web-vitals CLS.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';

const NETWORKS = {
  // Chrome DevTools / Lighthouse presets. Throughput in bytes per second, latency in ms (RTT).
  slow3g: { latency: 2000, down: 50_000, up: 50_000 },
  '3g': { latency: 563, down: 180_000, up: 84_375 },
  '4g': { latency: 150, down: 200_000, up: 93_750 }, // Lighthouse "slow 4G", 1.6 Mbps
  lte: { latency: 70, down: 1_500_000, up: 750_000 }, // 12 Mbps
  '5g': { latency: 20, down: 12_500_000, up: 6_250_000 }, // 100 Mbps
  wifi: null,
};

const base = process.env.BASE ?? 'http://localhost:3301';
const widths = (process.env.WIDTHS ?? '390,820,1180,1440').split(',').map(Number);
const nets = (process.env.NETS ?? 'slow3g,3g,4g,lte,5g,wifi').split(',');
const par = Number(process.env.PAR ?? 4);
const paths = process.argv.slice(2);

const INIT = () => {
  window.__shifts = [];
  window.__lcp = 0;
  const sel = (n) => {
    if (!n || n.nodeType !== 1) return n?.nodeName ?? '?';
    const parts = [];
    for (let e = n, i = 0; e && e.nodeType === 1 && i < 3; e = e.parentElement, i++) {
      const cls = (typeof e.className === 'string' ? e.className : '')
        .split(' ')
        .filter((c) => c && !c.includes(':'))
        .slice(0, 3)
        .join('.');
      parts.unshift(e.tagName.toLowerCase() + (cls ? '.' + cls : ''));
    }
    const text = (n.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return parts.join(' > ') + (text ? ` "${text}"` : '');
  };
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      window.__shifts.push({
        t: Math.round(e.startTime),
        v: +e.value.toFixed(4),
        src: e.sources.map((s) => ({
          el: sel(s.node),
          dy: Math.round(s.currentRect.y - s.previousRect.y),
          dh: Math.round(s.currentRect.height - s.previousRect.height),
        })),
      });
    }
  }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => {
    const e = l.getEntries().at(-1);
    if (e) window.__lcp = Math.round(e.startTime);
  }).observe({ type: 'largest-contentful-paint', buffered: true });
};

async function run(browser, path, w, net) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: w < 1024 ? 844 : 900 },
    isMobile: w < 1024,
    hasTouch: w < 1024,
  });
  const p = await ctx.newPage();
  await p.addInitScript(INIT);
  const cdp = await ctx.newCDPSession(p);
  const n = NETWORKS[net];
  if (n) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: n.latency,
      downloadThroughput: n.down,
      uploadThroughput: n.up,
    });
  }
  if (w < 1024) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const t0 = Date.now();
  let data = null;
  try {
    await p.goto(base + path, { waitUntil: 'commit', timeout: 180000 });
    // First real data: a body row or a headline number on screen.
    await p
      .waitForFunction(
        () =>
          document.querySelector('tbody tr td, [data-loaded], dd, .roll-strip') &&
          !document.querySelector('[data-skeleton]:not([hidden])'),
        null,
        { timeout: 180000, polling: 100 },
      )
      .then(() => (data = Date.now() - t0))
      .catch(() => {});
    await p.waitForLoadState('load', { timeout: 180000 }).catch(() => {});
    await p.waitForTimeout(n ? 2500 : 1500);
    // Scroll through once: shifts below the fold count too (images, late fonts, hydration).
    await p.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
    });
    await p.waitForTimeout(600);
  } catch (e) {
    await ctx.close();
    return { path, w, net, error: String(e).slice(0, 120) };
  }
  const r = await p.evaluate(() => {
    const res = performance.getEntriesByType('resource');
    const nav = performance.getEntriesByType('navigation')[0];
    const kb = (list) => Math.round(list.reduce((n, e) => n + e.transferSize, 0) / 1024);
    return {
      shifts: window.__shifts,
      lcp: window.__lcp,
      bytes: {
        html: kb([nav]),
        js: kb(res.filter((e) => /\.js(\?|$)/.test(e.name))),
        css: kb(res.filter((e) => /\.css(\?|$)/.test(e.name))),
        font: kb(res.filter((e) => /\.woff2/.test(e.name))),
        all: kb([nav, ...res]),
      },
      requests: res.length,
      htmlEnd: Math.round(nav.responseEnd),
    };
  });
  await ctx.close();
  const cls = +r.shifts.reduce((a, s) => a + s.v, 0).toFixed(4);
  return { path, w, net, cls, data, ...r };
}

const jobs = [];
for (const path of paths) for (const w of widths) for (const net of nets) jobs.push([path, w, net]);
const browser = await chromium.launch();
const results = [];
let next = 0;
await Promise.all(
  Array.from({ length: par }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const r = await run(browser, ...job);
      results.push(r);
      const flag = r.error ? 'ERR ' : r.cls > 0.1 ? 'BAD ' : r.cls > 0.02 ? 'warn' : 'ok  ';
      console.log(
        `${flag} ${String(r.cls ?? '-').padEnd(7)} lcp ${String(r.lcp ?? '-').padStart(6)}ms data ${String(r.data ?? '-').padStart(6)}ms html ${String(r.htmlEnd ?? '-').padStart(6)}ms js ${r.bytes?.js ?? '-'}K all ${r.bytes?.all ?? '-'}K  ${r.net.padEnd(6)} ${String(r.w).padEnd(4)} ${r.path}${r.error ? ' ' + r.error : ''}`,
      );
    }
  }),
);
await browser.close();
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(results, null, 2));
