/**
 * Downloads a logo for every token the platform shows (vault assets, lending reserves, Morpho
 * market tokens, tokens behind Pendle principal tokens), resizes it to 96×96 WebP and writes public/logos/tokens/<key>.webp, where key is
 * `${chainId}-${lowercase address}` (or `solana-${mint}`). Regenerates src/lib/token-logos.generated.ts.
 *
 *   bun run --cwd apps/web sync:token-logos      (needs DATABASE_URL and COINGECKO_API_KEY)
 *
 * Tokens are listed from the newest snapshots in our database, never by symbol: symbols collide.
 * Sources, in order: CoinGecko's image for the token contract (or for the same address on another
 * chain when the symbol matches: bridged tokens often share one address), then the logo Morpho's API lists
 * for the token. A token with neither gets initials in the UI. Existing files are kept.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { SQL } from 'bun';
import sharp from 'sharp';

const ROOT = new URL('../public/logos/tokens/', import.meta.url);
const KEY = process.env.COINGECKO_API_KEY?.trim();
const PRO = process.env.COINGECKO_API_PLAN?.trim() === 'pro';
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing');
const CG = KEY && PRO ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const CG_HEADERS: Record<string, string> = { accept: 'application/json' };
if (KEY) CG_HEADERS[PRO ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = KEY;
const GAP = KEY ? (PRO ? 300 : 2500) : 20_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Token {
  chain: number | 'solana';
  address: string;
  symbol: string;
  /** Logo the venue's own API lists, used when CoinGecko has none. */
  fallback?: string;
}

const keyOf = (t: Pick<Token, 'chain' | 'address'>) =>
  `${t.chain}-${t.chain === 'solana' ? t.address : t.address.toLowerCase()}`;

interface AssetRef {
  address?: string;
  mint?: string;
  symbol: string;
}
/** The parts of each snapshot payload this script reads. */
interface Payload {
  chainId?: number;
  markets?: {
    chainId: number;
    reserves?: { asset: string; symbol: string }[];
    /** pendle:markets: the token behind a principal token. */
    yieldToken?: string | null;
    yieldTokenSymbol?: string | null;
    asset?: { address: string; symbol: string | null };
    liquidityUsd?: number | null;
  }[];
  tokens?: Record<
    string,
    { meta?: { chain_id: number; address: string; symbol: string; logo_uri?: string | null } }
  >;
  vaults?: { chainId?: number; asset?: AssetRef }[];
  /** morpho:market-params: `${chainId}:${marketId}` -> token addresses. */
  params?: Record<string, { loan: string; collateral: string | null }>;
}
interface Coin {
  symbol?: string;
  image?: { large?: string };
}

const sql = new SQL(process.env.DATABASE_URL, { max: 1 });
const snaps: { source: string; payload: Payload }[] = await sql`
  select distinct on (source) source, payload from api_snapshots
  where source in ('aave:markets', 'morpho', 'morpho:vaults', 'lagoon:vaults', 'euler:vaults',
                   'atoma:vaults', 'kamino:vaults', 'morpho:market-params', 'pendle:markets')
  order by source, fetched_at desc`;
await sql.close();

const tokens = new Map<string, Token>();
const add = (t: Token) => {
  if (!t.address) return;
  const k = keyOf(t);
  const had = tokens.get(k);
  tokens.set(k, { ...had, ...t, fallback: t.fallback ?? had?.fallback });
};
for (const { source, payload: p } of snaps) {
  if (source === 'aave:markets') {
    for (const m of p.markets ?? [])
      for (const r of m.reserves ?? [])
        add({ chain: m.chainId, address: r.asset, symbol: r.symbol });
  } else if (source === 'morpho') {
    for (const t of Object.values(p.tokens ?? {})) {
      const meta = t.meta;
      if (!meta?.address) continue;
      add({
        chain: meta.chain_id,
        address: meta.address,
        symbol: meta.symbol,
        fallback: meta.logo_uri ?? undefined,
      });
    }
  } else if (source === 'morpho:market-params') {
    // Addresses only; the symbol is filled from CoinGecko below when another source lacks it.
    for (const [k, t] of Object.entries(p.params ?? {})) {
      const chain = Number(k.split(':')[0]);
      for (const address of [t.loan, t.collateral])
        if (address && !tokens.has(keyOf({ chain, address }))) add({ chain, address, symbol: '' });
    }
  } else if (source === 'pendle:markets') {
    // Only markets near or above the listing floor; the rest is mostly test tokens.
    for (const m of p.markets ?? [])
      if (m.yieldToken && m.asset && (m.liquidityUsd ?? 0) >= 50_000) {
        add({ chain: m.chainId, address: m.yieldToken, symbol: m.yieldTokenSymbol ?? '' });
        add({ chain: m.chainId, address: m.asset.address, symbol: m.asset.symbol ?? '' });
      }
  } else if (source === 'kamino:vaults') {
    for (const v of p.vaults ?? [])
      if (v.asset?.mint) add({ chain: 'solana', address: v.asset.mint, symbol: v.asset.symbol });
  } else {
    for (const v of p.vaults ?? []) {
      const chain = v.chainId ?? p.chainId;
      if (v.asset?.address && typeof chain === 'number')
        add({ chain, address: v.asset.address, symbol: v.asset.symbol });
    }
  }
}

async function cg<T = Coin>(path: string): Promise<T | null> {
  for (let i = 0; i < 4; i++) {
    await sleep(GAP);
    const res = await fetch(CG + path, { headers: CG_HEADERS });
    if (res.status === 429) {
      await sleep(60_000);
      continue;
    }
    return res.ok ? ((await res.json()) as T) : null;
  }
  return null;
}

const platforms = new Map<number | 'solana', string>([['solana', 'solana']]);
for (const p of (await cg<{ id: string; chain_identifier: number | null }[]>('/asset_platforms')) ??
  [])
  if (p.chain_identifier !== null) platforms.set(p.chain_identifier, p.id);

async function save(key: string, url: string): Promise<boolean> {
  const res = await fetch(url, { headers: { accept: 'image/*' } }).catch(() => null);
  if (!res?.ok) return false;
  const input = Buffer.from(await res.arrayBuffer());
  const out = await sharp(input, { density: 300 })
    .resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88 })
    .toBuffer()
    .catch(() => null);
  if (!out) return false;
  await writeFile(new URL(`${key}.webp`, ROOT), out);
  return true;
}

await mkdir(ROOT, { recursive: true });
const missing: string[] = [];
let fetched = 0;
for (const [key, t] of tokens) {
  if (existsSync(new URL(`${key}.webp`, ROOT))) continue;
  const platform = platforms.get(t.chain);
  const coin = platform
    ? await cg(
        `/coins/${platform}/contract/${t.chain === 'solana' ? t.address : t.address.toLowerCase()}`,
      )
    : null;
  // Bridged tokens (LayerZero OFTs and the like) often keep one address on every chain, and
  // CoinGecko may list them only on some. Accept the same address elsewhere only when the symbol matches.
  let image: string | undefined = coin?.image?.large;
  if (!image && t.chain !== 'solana') {
    for (const other of ['ethereum', 'arbitrum-one', 'base', 'optimistic-ethereum']) {
      if (other === platform) continue;
      const c = await cg(`/coins/${other}/contract/${t.address.toLowerCase()}`);
      if (c?.image?.large && t.symbol && c.symbol?.toLowerCase() === t.symbol.toLowerCase()) {
        image = c.image.large;
        break;
      }
    }
  }
  const ok =
    (image && !image.includes('missing') && (await save(key, image))) ||
    (t.fallback && (await save(key, t.fallback)));
  if (ok) fetched++;
  else missing.push(`${t.symbol || coin?.symbol?.toUpperCase() || '?'} (${key})`);
}

const onDisk = (await readdir(ROOT)).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5));
await writeFile(
  new URL('../src/lib/token-logos.generated.ts', import.meta.url),
  `// Generated by scripts/sync-token-logos.ts. Do not edit by hand.
// Keys (\`\${chainId}-\${address}\`, \`solana-\${mint}\`) that have public/logos/tokens/<key>.webp.

export const TOKEN_LOGOS: readonly string[] = ${JSON.stringify(onDisk.sort())};
`,
);
console.error(`tokens: ${tokens.size}, fetched now: ${fetched}, on disk: ${onDisk.length}`);
if (missing.length) console.error(`no logo: ${missing.join(', ')}`);
