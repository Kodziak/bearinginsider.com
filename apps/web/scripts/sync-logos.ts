/**
 * Downloads product, curator and provider logos, resizes them to 96×96 WebP and
 * writes them to public/logos. Also regenerates src/lib/logos.generated.ts.
 * Logos are self-hosted, so pages make no third-party image requests.
 *
 *   bun run --cwd apps/web sync:logos
 *
 * Sources:
 *   - Midas products: CoinGecko token image, looked up by token contract (Ethereum, then Arbitrum).
 *   - Accountable products and curators: `company_logo` from the Accountable public API.
 *   - Morpho vault curators: `image_url` of verified curators from api.morpho.org/v0/curators
 *     (Morpho vaults use their curator's logo).
 *   - Lagoon vault curators: `curators[].logoUrl` from app.lagoon.finance/api/vaults (one request).
 *   - Euler curators: `logo` of the entities in Euler's labels, v3.euler.finance/v3/labels/entities (one request).
 *   - Upshift: the provider mark is the apple-touch-icon of upshift.finance (its own site); each
 *     vault's `vault_logo_url` from api.upshift.finance (one request), only where it is not empty.
 *   - Nest (Plume): the provider mark is the apple-touch-icon of plume.org; each vault's `icon` from
 *     api.nest.credit/v1/vaults (one request).
 *   - Ember: the provider mark is the icon ember.so declares; each vault's `logoUrl` and its managers'
 *     `logoUrl` from vaults.api.prod.ember.so/api/v2/vaults (one request).
 *   - Providers: DefiLlama protocol icons (Kamino included).
 *   - xStocks: the apple-touch-icon of xstocks.fi (its own site).
 * A product without a logo falls back to initials in the UI. Logos are never invented.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import {
  EMBER_API,
  NEST_API,
  classifyUpshift,
  emberVaultSlug,
  nestVaultSlug,
  upshiftListUrl,
  upshiftRawSchema,
  upshiftVaultSlug,
} from '@bearing/core';
import { PRODUCTS, resolveCurator } from '@bearing/registry';
import sharp from 'sharp';

const ROOT = new URL('../public/logos/', import.meta.url);
const ACCOUNTABLE = 'https://yield.accountable.capital';
const CG_PLATFORM: Record<number, string> = { 1: 'ethereum', 42161: 'arbitrum-one' };
const MORPHO_API = 'https://api.morpho.org/v0';
const PROVIDER_ICONS = {
  midas: 'https://icons.llamao.fi/icons/protocols/midas-rwa?w=192&h=192',
  accountable: 'https://icons.llamao.fi/icons/protocols/accountable?w=192&h=192',
  morpho: 'https://icons.llamao.fi/icons/protocols/morpho?w=192&h=192',
  tydro: 'https://icons.llamao.fi/icons/protocols/tydro?w=192&h=192',
  avant: 'https://icons.llamao.fi/icons/protocols/avant-protocol?w=192&h=192',
  atoma: 'https://icons.llamao.fi/icons/protocols/atoma?w=192&h=192',
  lagoon: 'https://icons.llamao.fi/icons/protocols/lagoon?w=192&h=192',
  euler: 'https://icons.llamao.fi/icons/protocols/euler-v2?w=192&h=192',
  kamino: 'https://icons.llamao.fi/icons/protocols/kamino?w=192&h=192',
  robinhood: 'https://icons.llamao.fi/icons/protocols/robinhood?w=192&h=192',
  coinbase: 'https://icons.llamao.fi/icons/protocols/coinbase?w=192&h=192',
  ondo: 'https://icons.llamao.fi/icons/protocols/ondo-finance?w=192&h=192',
  // Backpack's own site and CDN are not used (its terms); the same DefiLlama icon set as the rest.
  backpack: 'https://icons.llamao.fi/icons/protocols/backpack?w=192&h=192',
  sky: 'https://icons.llamao.fi/icons/protocols/sky?w=192&h=192',
  ethena: 'https://icons.llamao.fi/icons/protocols/ethena?w=192&h=192',
  spark: 'https://icons.llamao.fi/icons/protocols/spark?w=192&h=192',
  maple: 'https://icons.llamao.fi/icons/protocols/maple?w=192&h=192',
  fluid: 'https://icons.llamao.fi/icons/protocols/fluid?w=192&h=192',
  circle: 'https://icons.llamao.fi/icons/protocols/circle?w=192&h=192',
  centrifuge: 'https://icons.llamao.fi/icons/protocols/centrifuge?w=192&h=192',
  pendle: 'https://icons.llamao.fi/icons/protocols/pendle?w=192&h=192',
  aave: 'https://icons.llamao.fi/icons/protocols/aave?w=192&h=192',
  compound: 'https://icons.llamao.fi/icons/protocols/compound-finance?w=192&h=192',
  jupiter: 'https://icons.llamao.fi/icons/protocols/jupiter-lend?w=192&h=192',
  // Wildcat Protocol's listing; the same mark as the icon wildcat.finance declares (checked 2026-12-16).
  wildcat: 'https://icons.llamao.fi/icons/protocols/wildcat-protocol?w=192&h=192',
} as const;

/**
 * Accountable publishes only a wide wordmark for these curators, which is unreadable in a square
 * avatar. Official square marks taken from the company's own site (apple-touch-icon, webclip or
 * favicon, as declared in its <link rel="icon"> tags). They replace the wordmark on disk. A
 * curator not listed here and without a square mark falls back to the Accountable provider logo.
 */
const CURATOR_OVERRIDES: Record<string, string> = {
  Hyperithm:
    'https://cdn.prod.website-files.com/6687af31a5e138c07f97d098/6752bca444d6c63b2a192daf_%E1%84%8C%E1%85%A6%E1%84%86%E1%85%A9%E1%86%A8%E1%84%8B%E1%85%B3%E1%86%AF-%E1%84%8B%E1%85%B5%E1%86%B8%E1%84%85%E1%85%A7%E1%86%A8%E1%84%92%E1%85%A2%E1%84%8C%E1%85%AE%E1%84%89%E1%85%A6%E1%84%8B%E1%85%AD_-001%20(1).png',
  'Salt Markets': 'https://saltmarkets.xyz/logos/apple-touch-icon.png',
  OnRe: 'https://cdn.prod.website-files.com/67fd717e93328e7d586b1b6e/67fe53d1fda65afd42205c5c_Webclip.png',
  'Yuzu Money': 'https://yuzu.money/icon.svg',
  Aegis: 'https://aegis.im/apple-touch-icon.png',
  Keyrock: 'https://keyrock.com/assets/uploads/2024/04/cropped-Favicon-1-180x180.png',
  RockawayX:
    'https://cdn.prod.website-files.com/67b5fd8c7fe2b577cd1c3034/67d9565be533b18ad25c1710_webclip.png',
  'K3 Capital':
    'https://cdn.prod.website-files.com/675844d9a635db4e94a73237/67584945e3b5b3fcb424e763_k3-256.png',
  'Vectis Finance': 'https://vectis.finance/apple-touch-icon.png',
  'Neutral Trade': 'https://neutral.trade/apple-icon-180.png',
  'Morini Capital':
    'https://cdn.prod.website-files.com/62189c002a9ba198b63a6a99/6a097f9452ebe3e112891702_Webclip.png',
  // Curators with no logo in any provider API, or only a wordmark: their own site (checked 2026-12-14).
  // Valos: valos.io is the url Euler's labels give; this is its apple-touch-icon.
  Valos:
    'https://cdn.prod.website-files.com/68a28f075452a7c98c9d0432/68a3ab969310ec9fa6395984_valos-wc2.png',
  Nysa: 'https://nysa.finance/assets/logo.png',
  Superstate: 'https://superstate.com/favicon.svg',
};

/*
 * Kept on disk as is, never fetched by this script (there is no file to download):
 * - curators/fasanara.webp: the mark-only SVG inlined in the header of www.fasanara.com
 *   (`logo_only_metal_svg`); the site declares no icon bigger than a 32px favicon (2026-12-14).
 */

/** Issuers that run their own products are their own curator: the curator mark is the provider's. */
const ISSUER_CURATORS: Record<string, keyof typeof PROVIDER_ICONS> = {
  Atoma: 'atoma',
  Avant: 'avant',
};

/** Upshift's own mark: the apple-touch-icon its site declares (checked 2026-12-07). */
const UPSHIFT_ICON =
  'https://cdn.prod.website-files.com/69fced2dc843fe30f0a4d650/6a333a80e39f403445e84c95_favicon.png';

/** Plume's own mark: the apple-touch-icon www.plume.org declares (checked 2026-12-12). */
const PLUME_ICON = 'https://www.plume.org/apple-icon-180x180.png';

/** Ember's own mark: the apple-touch-icon ember.so declares (checked 2026-12-16). */
/** Concrete's own mark: the icon concrete.xyz declares in <link rel="apple-touch-icon"> (checked 2026-12-16). */
const CONCRETE_ICON =
  'https://cdn.prod.website-files.com/65c338803ff9f9ad1759ab52/65c33c895ae02f516dd345d1_webclip.png';
const EMBER_ICON = 'https://ember.so/favicon-ember-192x192.png';

/** Pareto's own mark: the icon pareto.credit declares in <link rel="icon"> (checked 2026-12-16). */
const PARETO_ICON = 'https://pareto.credit/favicon.svg';

/** Curvance's own mark: the icon docs.curvance.com declares for the site (checked 2026-12-16). */
const CURVANCE_ICON =
  'https://4091724113-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FsJ5CLOxFjcZYTs5pEZoN%2Ficon%2FkQROyCtfSQXOGpIytGXZ%2Fcurvance-logo-disk.svg?alt=media&token=8c3931ab-c0bc-4b75-8fef-bc2bf7c9b563';

/** xStocks' own mark: the apple-touch-icon xstocks.fi declares (checked 2026-12-08). */
const XSTOCKS_ICON = 'https://xstocks.fi/apple-touch-icon.png';

/**
 * Blockhouse's own mark: the only icon crypto.blockhouse.app declares is <link rel="icon"
 * href="/favicon.ico"> (checked 2026-12-18), an ICO sharp cannot read, so `fromIco` decodes it.
 */
const BLOCKHOUSE_ICON = 'https://crypto.blockhouse.app/favicon.ico';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

async function fetchOk(url: string, tries = 4): Promise<Response | null> {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url, { headers: { accept: 'application/json, image/*' } });
    if (res.status === 429) {
      await sleep(15_000);
      continue;
    }
    return res.ok ? res : null;
  }
  return null;
}

/**
 * A sharp pipeline for a downloaded logo. For an ICO file, its largest image: a PNG entry as is, a
 * 32-bit BMP entry (bottom-up BGRA) as raw RGBA. Anything else goes to sharp unchanged.
 */
function fromIco(buf: Buffer): ReturnType<typeof sharp> {
  // density: render SVGs (often a 48px viewBox) sharp before resizing; ignored for raster input.
  const plain = sharp(buf, { density: 300 });
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return plain;
  let best = { w: 0, size: 0, offset: 0 };
  for (let i = 0; i < buf.readUInt16LE(4); i++) {
    const e = 6 + 16 * i;
    const w = buf[e] || 256;
    if (w > best.w) best = { w, size: buf.readUInt32LE(e + 8), offset: buf.readUInt32LE(e + 12) };
  }
  const img = buf.subarray(best.offset, best.offset + best.size);
  if (img.readUInt32BE(0) === 0x89504e47) return sharp(img);
  const width = img.readInt32LE(4);
  const height = img.readInt32LE(8) / 2;
  if (img.readUInt16LE(14) !== 32) return plain;
  const start = img.readUInt32LE(0);
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = start + ((height - 1 - y) * width + x) * 4;
      const dst = (y * width + x) * 4;
      rgba[dst] = img[src + 2]!;
      rgba[dst + 1] = img[src + 1]!;
      rgba[dst + 2] = img[src]!;
      rgba[dst + 3] = img[src + 3]!;
    }
  }
  return sharp(rgba, { raw: { width, height, channels: 4 } });
}

/** Resize to 96×96 WebP and write public/logos/<dir>/<name>.webp. Returns the public path. */
async function save(dir: string, name: string, url: string): Promise<string | null> {
  if (existsSync(new URL(`${dir}/${name}.webp`, ROOT))) return `/logos/${dir}/${name}.webp`;
  const res = await fetchOk(url);
  if (!res) return null;
  const input = Buffer.from(await res.arrayBuffer());
  await mkdir(new URL(`${dir}/`, ROOT), { recursive: true });
  const out = await fromIco(input)
    .resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88 })
    .toBuffer();
  await writeFile(new URL(`${dir}/${name}.webp`, ROOT), out);
  return `/logos/${dir}/${name}.webp`;
}

const MAP_ONLY = process.argv.includes('--map-only');
const products: Record<string, string> = {};
const curators: Record<string, string> = {};
const providers: Record<string, string> = {};

for (const [p, url] of MAP_ONLY ? [] : Object.entries(PROVIDER_ICONS)) {
  const path = await save('providers', p, url);
  if (path) providers[p] = path;
}

// Accountable: one logo per curator, which the curator's products reuse.
const acc = (MAP_ONLY ? { items: [] } : await (await fetch(`${ACCOUNTABLE}/api/loan`)).json()) as {
  items: { id: number; company_name: string; company_logo: string | null }[];
  private_items?: { id: number; company_name: string; company_logo: string | null }[];
};
for (const l of [...acc.items, ...(acc.private_items ?? [])]) {
  if (!l.company_logo) continue;
  const key = slugify(l.company_name);
  curators[l.company_name] ??= (await save('curators', key, ACCOUNTABLE + l.company_logo)) ?? '';
  if (curators[l.company_name]) products[`accountable-${l.id}`] = curators[l.company_name]!;
}
for (const k of Object.keys(curators)) if (!curators[k]) delete curators[k];

// Square marks from the curators' own sites replace the Accountable wordmarks.
if (!MAP_ONLY) {
  for (const [name, url] of Object.entries(CURATOR_OVERRIDES)) {
    const file = new URL(`curators/${slugify(name)}.webp`, ROOT);
    const had = existsSync(file);
    if (had) await rm(file);
    const path = await save('curators', slugify(name), url).catch(() => null);
    if (!path) console.error(`${name}: override failed, no logo`);
  }
  for (const [name, p] of Object.entries(ISSUER_CURATORS)) {
    const path = await save('curators', slugify(name), PROVIDER_ICONS[p]).catch(() => null);
    if (!path) console.error(`${name}: issuer curator logo failed`);
  }
}

// Upshift: the provider mark from its own site, then each listed vault's own logo, saved under the
// product slug. A vault with no logo URL gets initials.
if (!MAP_ONLY) {
  const xs = await save('providers', 'xstocks', XSTOCKS_ICON).catch(() => null);
  if (xs) providers.xstocks = xs;
  const path = await save('providers', 'upshift', UPSHIFT_ICON).catch(() => null);
  if (path) providers.upshift = path;
  else console.error('Upshift provider logo failed');
  const res = await fetchOk(upshiftListUrl);
  const list = res ? ((await res.json()) as unknown[]) : [];
  // Strategists (curators) of the listed vaults: `strategist_logo`, keyed by registry name. An existing file
  // wins. Some logos carry a broken "/img/strategist/" prefix before the real URL.
  const strategists = new Set<string>();
  for (const r of list as {
    hardcoded_strategists?: { strategist_name?: string; strategist_logo?: string | null }[];
  }[]) {
    for (const s of r.hardcoded_strategists ?? []) {
      const url = s.strategist_logo?.replace(/^\/img\/strategist\//, '').trim();
      const name = s.strategist_name && resolveCurator(s.strategist_name).name;
      if (!name || /test/i.test(name) || !url?.startsWith('https://') || strategists.has(name))
        continue;
      strategists.add(name);
      const saved = await save('curators', slugify(name), url).catch(() => null);
      if (!saved) console.error(`${s.strategist_name}: Upshift strategist logo failed`);
    }
  }
  const seen = new Set<string>();
  for (const r of list) {
    const raw = upshiftRawSchema.safeParse(r);
    if (!raw.success || !raw.data.vault_logo_url?.trim()) continue;
    const c = classifyUpshift(raw.data);
    if (!c.in) continue;
    const slug = upshiftVaultSlug(c.chain.chainId, raw.data.address);
    if (seen.has(slug)) continue;
    seen.add(slug);
    const url = raw.data.vault_logo_url.trim();
    const saved = url.startsWith('https://')
      ? await save('products', slug, url).catch(() => null)
      : null;
    if (!saved) console.error(`${raw.data.vault_name}: Upshift vault logo failed`);
  }
}

// Nest (Plume): the provider mark from plume.org, then each vault's own icon under its page slug.
if (!MAP_ONLY) {
  const path = await save('providers', 'nest', PLUME_ICON).catch(() => null);
  if (path) providers.nest = path;
  else console.error('Nest provider logo failed');
  const res = await fetchOk(`${NEST_API}/vaults`);
  const body = res ? ((await res.json()) as { data?: { slug?: string; icon?: string }[] }) : {};
  for (const r of body.data ?? []) {
    const url = r.icon?.trim();
    if (!r.slug || !url?.startsWith('https://')) continue;
    const saved = await save('products', nestVaultSlug(r.slug), url).catch(() => null);
    if (!saved) console.error(`${r.slug}: Nest vault logo failed`);
  }
}

// Pareto: the provider mark from pareto.credit. Its vaults use it (no per-vault marks are published).
if (!MAP_ONLY) {
  const path = await save('providers', 'pareto', PARETO_ICON).catch(() => null);
  if (path) providers.pareto = path;
  else console.error('Pareto provider logo failed');
  // Pareto curates its own vaults: its curator mark is the provider's.
  await save('curators', 'pareto', PARETO_ICON).catch(() => null);
}

// Curvance: the provider mark from the icon its docs declare.
if (!MAP_ONLY) {
  const path = await save('providers', 'curvance', CURVANCE_ICON).catch(() => null);
  if (path) providers.curvance = path;
  else console.error('Curvance provider logo failed');
}

// Blockhouse: the provider mark from crypto.blockhouse.app. Its vaults use it.
if (!MAP_ONLY) {
  const path = await save('providers', 'blockhouse', BLOCKHOUSE_ICON).catch(() => null);
  if (path) providers.blockhouse = path;
  else console.error('Blockhouse provider logo failed');
}

// Concrete: the provider mark from concrete.xyz. Its vaults use it (no per-vault marks are read).
if (!MAP_ONLY) {
  const path = await save('providers', 'concrete', CONCRETE_ICON).catch(() => null);
  if (path) providers.concrete = path;
  else console.error('Concrete provider logo failed');
}

// Ember: the provider mark from ember.so, then each live vault's logo under its page slug and its
// managers' logos. An existing curator file wins.
if (!MAP_ONLY) {
  const path = await save('providers', 'ember', EMBER_ICON).catch(() => null);
  if (path) providers.ember = path;
  else console.error('Ember provider logo failed');
  const res = await fetchOk(EMBER_API);
  const body = res
    ? ((await res.json()) as {
        name: string;
        status?: string;
        logoUrl?: string | null;
        managers?: { name: string; logoUrl?: string | null }[];
        detailsByChain?: Record<string, { receiptCoin?: { symbol?: string } | null }>;
      }[])
    : [];
  const seen = new Set<string>();
  for (const v of body) {
    const symbol = Object.values(v.detailsByChain ?? {})[0]?.receiptCoin?.symbol;
    if (v.status !== 'active' || !symbol) continue;
    const jobs = [
      { dir: 'products', name: emberVaultSlug(symbol), url: v.logoUrl },
      ...(v.managers ?? []).map((m) => ({
        dir: 'curators',
        name: slugify(m.name),
        url: m.logoUrl,
      })),
    ];
    for (const j of jobs) {
      if (!j.url?.startsWith('https://') || seen.has(`${j.dir}/${j.name}`)) continue;
      seen.add(`${j.dir}/${j.name}`);
      const saved = await save(j.dir, j.name, j.url).catch(() => null);
      if (!saved) console.error(`${j.name}: Ember logo failed`);
    }
  }
}

// Lagoon: curators of the listed vaults, keyed by name like the others. An existing file wins, so a
// curator Morpho or Accountable already gave a logo keeps it.
if (!MAP_ONLY) {
  const res = await fetchOk('https://app.lagoon.finance/api/vaults?pageSize=100');
  const body = res
    ? ((await res.json()) as {
        vaults: { curators?: { name: string; logoUrl?: string | null }[] }[];
      })
    : { vaults: [] };
  const seen = new Set<string>();
  for (const c of body.vaults.flatMap((v) => v.curators ?? [])) {
    if (!c.logoUrl || seen.has(c.name)) continue;
    seen.add(c.name);
    const path = await save('curators', slugify(c.name), c.logoUrl).catch(() => null);
    if (!path) console.error(`${c.name}: Lagoon curator logo failed`);
  }
}

// Euler: the curator entities in Euler's labels, keyed by name. An existing file wins.
if (!MAP_ONLY) {
  const res = await fetchOk('https://v3.euler.finance/v3/labels/entities?limit=100');
  const body = res
    ? ((await res.json()) as { data: { name: string; logo?: string | null }[] })
    : { data: [] };
  for (const e of body.data) {
    if (!e.logo) continue;
    const path = await save('curators', slugify(e.name), e.logo).catch(() => null);
    if (!path) console.error(`${e.name}: Euler curator logo failed`);
  }
}

// Morpho: verified curators only, keyed by name like the Accountable ones (the UI looks up by name).
if (!MAP_ONLY) {
  const res = await fetchOk(`${MORPHO_API}/curators`);
  const body = res
    ? ((await res.json()) as {
        data: { name: string; image_url: string | null; verified: boolean }[];
      })
    : { data: [] };
  for (const c of body.data) {
    if (!c.verified || !c.image_url) continue;
    const path = await save('curators', slugify(c.name), c.image_url).catch(() => null);
    if (!path) console.error(`Morpho curator ${c.name}: no logo`);
  }
}

// Midas: CoinGecko by token contract. The public API allows a few calls per minute.
for (const product of PRODUCTS.filter((x) => x.provider === 'midas' && !MAP_ONLY)) {
  if (existsSync(new URL(`products/${product.slug}.webp`, ROOT))) continue;
  let found: string | null = null;
  for (const d of product.deployments) {
    const platform = CG_PLATFORM[d.chainId];
    const token = d.contracts.find((c) => c.role === 'midas.token');
    if (!platform || !token || found) continue;
    const res = await fetchOk(
      `https://api.coingecko.com/api/v3/coins/${platform}/contract/${token.address.toLowerCase()}`,
    );
    await sleep(4_000);
    if (!res) continue;
    const coin = (await res.json()) as { image?: { large?: string } };
    if (coin.image?.large && !coin.image.large.includes('missing')) {
      found = await save('products', product.slug, coin.image.large);
    }
  }
  if (found) products[product.slug] = found;
  console.error(`${product.name}: ${found ?? 'no logo'}`);
}

// The map is built from what is on disk, so an interrupted run still yields a usable map.
const list = async (dir: string) =>
  existsSync(new URL(`${dir}/`, ROOT))
    ? (await readdir(new URL(`${dir}/`, ROOT)))
        .filter((f) => f.endsWith('.webp'))
        .map((f) => f.slice(0, -5))
        .toSorted()
    : [];
/**
 * Classify a saved logo so the UI can render it legibly:
 * - wordmark: the visible content is much wider than tall, unreadable in a square avatar,
 * - light: the visible pixels are mostly light (made for dark backgrounds), needs a dark tile.
 */
async function classify(dir: string, slug: string) {
  const file = new URL(`${dir}/${slug}.webp`, ROOT).pathname;
  const trimmed = await sharp(file).trim().toBuffer({ resolveWithObject: true });
  const aspect = trimmed.info.width / Math.max(1, trimmed.info.height);
  const { data } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let lum = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255;
    if (a < 0.5) continue;
    lum += (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
    n++;
  }
  const coverage = n / (data.length / 4);
  return { wordmark: aspect > 1.8, light: n > 0 && lum / n > 0.8 && coverage < 0.9 };
}
const flags = async (dir: string) => {
  const out = { wordmark: [] as string[], light: [] as string[] };
  for (const slug of await list(dir)) {
    const c = await classify(dir, slug);
    if (c.wordmark) out.wordmark.push(`${dir}/${slug}`);
    if (c.light) out.light.push(`${dir}/${slug}`);
  }
  return out;
};
const f = {
  products: await flags('products'),
  curators: await flags('curators'),
  providers: await flags('providers'),
};
const WORDMARK = [...f.products.wordmark, ...f.curators.wordmark, ...f.providers.wordmark];
const LIGHT = [...f.products.light, ...f.curators.light, ...f.providers.light];

await writeFile(
  new URL('../src/lib/logos.generated.ts', import.meta.url),
  `// Generated by scripts/sync-logos.ts. Do not edit by hand.
// Slugs that have a self-hosted logo in public/logos/<dir>/<slug>.webp. Missing slugs fall back.

export const PRODUCT_LOGOS: readonly string[] = ${JSON.stringify(await list('products'))};

export const CURATOR_LOGOS: readonly string[] = ${JSON.stringify(await list('curators'))};

export const PROVIDER_LOGOS: readonly string[] = ${JSON.stringify(await list('providers'))};

/** Wide wordmarks (dir/slug): unreadable in a square avatar, so the UI shows initials instead. */
export const WORDMARK_LOGOS: readonly string[] = ${JSON.stringify(WORDMARK)};

/** Light marks made for dark backgrounds (dir/slug): rendered on a dark tile. */
export const LIGHT_LOGOS: readonly string[] = ${JSON.stringify(LIGHT)};
`,
);
console.error(
  `logos on disk: ${(await list('products')).length} products, ${(await list('curators')).length} curators`,
);
