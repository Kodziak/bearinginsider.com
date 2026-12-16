/**
 * Downloads a logo for every xStock Backed lists, resizes it to 96×96 WebP and writes
 * public/logos/equities/<lowercase symbol>.webp (the equity slug). Regenerates
 * src/lib/equity-logos.generated.ts and records each file's source in scripts/equity-logo-sources.json
 * (kept out of public/ on purpose).
 *
 *   bun run --cwd apps/web sync:equity-logos      (COINGECKO_API_KEY optional)
 *
 * Assets come from Backed's public API, so no database access is needed. Sources, in order:
 * CoinGecko's image for the asset's `coingeckoId` (skipped without a key, to not hammer the public
 * API), then the `logo` URL the issuer's API lists. An asset with neither gets initials in the UI.
 * Existing files are kept, so reruns are incremental.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const ROOT = new URL('../public/logos/equities/', import.meta.url);
const MANIFEST = new URL('./equity-logo-sources.json', import.meta.url);
const UA = 'bearing-indexer/1.0 (+https://bearinginsider.com)';
const KEY = process.env.COINGECKO_API_KEY?.trim();
const PRO = process.env.COINGECKO_API_PLAN?.trim() === 'pro';
const CG = KEY && PRO ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const CG_HEADERS: Record<string, string> = { accept: 'application/json', 'user-agent': UA };
if (KEY) CG_HEADERS[PRO ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = KEY;
const CG_GAP = PRO ? 300 : 2500;
/** About five downloads a second. */
const GAP = 200;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Asset {
  symbol: string;
  logo?: string | null;
  coingeckoId?: string | null;
}

/** GET with one retry on a network error or 5xx/429. */
async function get(url: string, headers: Record<string, string>): Promise<Response | null> {
  for (let i = 0; i < 2; i++) {
    const res = await fetch(url, { headers }).catch(() => null);
    if (res?.ok) return res;
    if (res && res.status < 500 && res.status !== 429) return null;
    await sleep(2000);
  }
  return null;
}

const assets = new Map<string, Asset>();
for (let page = 0; ; page++) {
  const res = await get(`https://api.xstocks.fi/api/v2/public/assets?page=${page}&pageSize=100`, {
    accept: 'application/json',
    'user-agent': UA,
  });
  if (!res) throw new Error(`assets page ${page} failed`);
  const body = (await res.json()) as {
    nodes: Asset[];
    page: { hasNextPage: boolean };
  };
  for (const a of body.nodes) assets.set(a.symbol.toLowerCase(), a);
  if (!body.page.hasNextPage) break;
  await sleep(GAP);
}

async function save(slug: string, url: string, headers: Record<string, string>) {
  await sleep(GAP);
  const res = await get(url, headers);
  if (!res) return false;
  const input = Buffer.from(await res.arrayBuffer());
  const out = await sharp(input, { density: 300 })
    .resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88 })
    .toBuffer()
    .catch(() => null);
  if (!out) return false;
  await writeFile(new URL(`${slug}.webp`, ROOT), out);
  return true;
}

async function coingeckoImage(id: string): Promise<string | null> {
  await sleep(CG_GAP);
  const res = await get(
    `${CG}/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`,
    CG_HEADERS,
  );
  const coin = res ? ((await res.json()) as { image?: { large?: string } }) : null;
  const image = coin?.image?.large;
  return image && !image.includes('missing') ? image : null;
}

/** Same rule as scripts/sync-logos.ts: mostly light visible pixels, so it needs a dark tile. */
async function isLight(slug: string) {
  const file = new URL(`${slug}.webp`, ROOT).pathname;
  const { data } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let lum = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! / 255 < 0.5) continue;
    lum += (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
    n++;
  }
  return n > 0 && lum / n > 0.8 && n / (data.length / 4) < 0.9;
}

await mkdir(ROOT, { recursive: true });
const manifest: Record<string, string> = existsSync(MANIFEST)
  ? JSON.parse(await readFile(MANIFEST, 'utf8'))
  : {};
const failed: string[] = [];
const counts: Record<string, number> = {};
for (const [slug, a] of assets) {
  if (!/^[a-z0-9._-]+$/.test(slug)) {
    failed.push(`${a.symbol} (unsafe file name)`);
    continue;
  }
  if (existsSync(new URL(`${slug}.webp`, ROOT))) continue;
  let source: string | null = null;
  if (KEY && a.coingeckoId) {
    const image = await coingeckoImage(a.coingeckoId);
    if (image && (await save(slug, image, { 'user-agent': UA, accept: 'image/*' })))
      source = 'coingecko';
  }
  if (!source && a.logo && (await save(slug, a.logo, { 'user-agent': UA, accept: 'image/*' })))
    source = 'issuer';
  if (source) {
    manifest[slug] = source;
    counts[source] = (counts[source] ?? 0) + 1;
  } else failed.push(a.symbol);
}

const onDisk = (await readdir(ROOT))
  .filter((f) => f.endsWith('.webp'))
  .map((f) => f.slice(0, -5))
  .sort();
const light: string[] = [];
for (const slug of onDisk) if (await isLight(slug)) light.push(slug);
for (const k of Object.keys(manifest)) if (!onDisk.includes(k)) delete manifest[k];
await writeFile(
  MANIFEST,
  `${JSON.stringify(Object.fromEntries(Object.entries(manifest).sort()), null, 2)}\n`,
);
await writeFile(
  new URL('../src/lib/equity-logos.generated.ts', import.meta.url),
  `// Generated by scripts/sync-equity-logos.ts. Do not edit by hand.
// Slugs that have public/logos/equities/<slug>.webp.

export const EQUITY_LOGOS: readonly string[] = ${JSON.stringify(onDisk)};
`,
);
// In a file of its own: every page's header reads it, and the list above is long.
await writeFile(
  new URL('../src/lib/equity-light-logos.generated.ts', import.meta.url),
  `// Generated by scripts/sync-equity-logos.ts. Do not edit by hand.
// The equity marks made for dark backgrounds.

export const EQUITY_LIGHT_LOGOS: readonly string[] = ${JSON.stringify(light)};
`,
);
console.error(
  `assets: ${assets.size}, fetched now: ${JSON.stringify(counts)}, on disk: ${onDisk.length}, light: ${light.length}`,
);
if (failed.length) console.error(`no logo (${failed.length}): ${failed.join(', ')}`);
