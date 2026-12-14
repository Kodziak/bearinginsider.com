// Sends every sitemap URL to IndexNow (Bing, Yandex, Seznam, Naver share submissions).
// Run after a deploy that adds or renames pages: `node apps/web/scripts/indexnow.mjs`.
// The key is public by design: IndexNow checks it at https://<host>/<key>.txt (apps/web/public).
import { readdirSync } from 'node:fs';

const HOST = 'bearinginsider.com';
const file = readdirSync(new URL('../public/', import.meta.url)).find((f) =>
  /^[0-9a-f]{32}\.txt$/.test(f),
);
if (!file) throw new Error('IndexNow key file missing in apps/web/public');
const key = file.slice(0, -4);

const xml = await (await fetch(`https://${HOST}/sitemap.xml`)).text();
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const res = await fetch('https://www.bing.com/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${file}`, urlList }),
});
console.log(`IndexNow: ${urlList.length} URLs, HTTP ${res.status}`);
