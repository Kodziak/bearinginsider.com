// Usage: bun apps/web/scripts/seo-audit.mjs <paths…>  Prints title, description, canonical, robots, JSON-LD types and h1 count of the hydrated DOM (dev server on :3301).
import { chromium } from 'playwright-core';
const b = await chromium.launch();
const p = await b.newPage();
for (const path of process.argv.slice(2)) {
  const res = await p.goto((process.env.BASE ?? 'http://localhost:3301') + path, {
    waitUntil: 'networkidle',
    timeout: 90000,
  });
  await p.waitForTimeout(500);
  const o = await p.evaluate(() => {
    const m = (s, a) => document.querySelector(s)?.getAttribute(a) ?? null;
    const types = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(
      (s) => {
        try {
          const j = JSON.parse(s.textContent);
          return (Array.isArray(j) ? j : [j]).map((x) => x['@type']);
        } catch {
          return ['INVALID'];
        }
      },
    );
    return {
      title: document.title,
      desc: m('meta[name=description]', 'content'),
      canon: m('link[rel=canonical]', 'href'),
      robots: m('meta[name=robots]', 'content'),
      ogUrl: m('meta[property="og:url"]', 'content'),
      ogImg: !!m('meta[property="og:image"]', 'content'),
      types,
      h1: document.querySelectorAll('h1').length,
    };
  });
  console.log(
    res.status(),
    path,
    `title(${o.title.length})=${o.title}`,
    `| desc(${o.desc?.length})`,
    `| canon=${o.canon?.replace(/^https?:\/\/[^/]+/, '') || null}`,
    `| robots=${o.robots}`,
    `| og:url=${o.ogUrl === o.canon}`,
    `og:image=${o.ogImg}`,
    `| ld=${o.types.join(',')}`,
    `| h1=${o.h1}`,
  );
}
await b.close();
