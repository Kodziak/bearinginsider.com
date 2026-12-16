import { headlineApy } from './vault-position';
import { getTbill } from './benchmarks';
import { getUniverse, type VaultSummary } from './data';
import { signed, CATEGORY_LABEL, chainLabel, pct, usd } from './format';
import { getReserve, poolReserveSeo } from './aave';
import { getMarket, type MorphoMarket } from './morpho';
import { PROVIDERS } from './providers';
import { clip, fit } from './seo';

const TITLE_MAX = 43; // the root template adds " · BearingInsider" (17): 60 in total
const DESC_MAX = 160;
// A twin's title needs its chain or platform, so it may use the room up to the full 78.
const TWIN_TITLE_MAX = 61;

export interface VaultSeo {
  v: VaultSummary;
  title: string;
  description: string;
  providerName: string;
  chains: string;
  apy: string | null;
  tvl: string | null;
  /** Percentage points over the 3-month T-bill, null without both numbers. */
  spreadPp: number | null;
  tbillApy: number | null;
  updatedAt: string;
}

/** Everything the vault title, description, OG image and JSON-LD say, computed once from live data. */
export async function getVaultSeo(slug: string): Promise<VaultSeo | null> {
  const [universe, tbill] = await Promise.all([getUniverse(), getTbill().catch(() => null)]);
  const v = universe.vaults.find((x) => x.slug === slug);
  if (!v) return null;

  const symbol = v.morpho?.symbol;
  const name = v.name;
  const candidates = [
    symbol && symbol !== name ? `${name} (${symbol}) yield, TVL and risk facts` : null,
    `${name} yield, TVL and risk facts`,
    `${name} yield and TVL`,
  ].filter((t): t is string => !!t);
  const providerName = PROVIDERS[v.provider]?.name ?? v.provider;
  const chains = v.chains.map(chainLabel).join(', ');
  // The same vault name on another chain or platform (Gauntlet USDC Prime on Ethereum and Base):
  // the title says which one, so no two pages share a title.
  const twins = universe.vaults.filter((x) => x.slug !== v.slug && x.name === name);
  const where = !twins.length
    ? null
    : twins.some((x) => x.chains.join() === v.chains.join())
      ? twins.some((x) => x.provider === v.provider)
        ? `${providerName}, ${chains}`
        : providerName
      : chains;
  const title = where
    ? fit([`${name} on ${where}: yield and TVL`, `${name} (${where})`], TWIN_TITLE_MAX)
    : fit(candidates, TITLE_MAX);
  const headline = headlineApy(v);
  const apy = headline === null ? null : pct(headline);
  const tbillApy = tbill?.apy ?? null;
  const spreadPp =
    headline !== null && tbillApy !== null && v.denomination === 'USD'
      ? (headline - tbillApy) * 100
      : null;
  const tvl = v.tvlUsd === null ? null : usd(v.tvlUsd);

  const kind = (CATEGORY_LABEL[v.category] ?? 'Vault').toLowerCase();
  const curated = v.curator && v.curator !== providerName ? `, curated by ${v.curator}` : '';
  const parts = [
    `${name}: ${kind} on ${providerName} (${chains})${curated}.`,
    apy
      ? `APY ${apy}${spreadPp === null ? '' : `, ${signed(spreadPp, 2, ' pp')} against the 3-month T-bill`}.`
      : null,
    tvl ? `TVL ${tvl}.` : null,
    'Contracts, oracles, fees and incident history.',
  ];
  return {
    v,
    title,
    description: clip(parts.filter(Boolean).join(' '), DESC_MAX),
    providerName,
    chains,
    apy,
    tvl,
    spreadPp,
    tbillApy,
    updatedAt: universe.updatedAt,
  };
}

export interface MarketSeo {
  m: MorphoMarket;
  title: string;
  description: string;
  chain: string;
  snapshotAt: string;
}

export async function getMarketSeo(id: string): Promise<MarketSeo | null> {
  const found = await getMarket(id);
  if (!found) return null;
  const { market: m, data } = found;
  const chain = chainLabel(m.chainId);
  const pair = `${m.collateral.symbol}/${m.loan.symbol}`;
  const title =
    [
      `${pair} Morpho market on ${chain} (${pct(m.lltv, 1)} LLTV)`,
      `${pair} Morpho market on ${chain}`,
    ].find((t) => t.length <= TITLE_MAX) ?? clip(`${pair} Morpho market`, TITLE_MAX);
  const bits = [
    `Morpho market lending ${m.loan.symbol} against ${m.collateral.symbol} collateral on ${chain}, ${pct(m.lltv, 1)} LLTV.`,
    m.supplyApy !== null ? `Supply APY ${pct(m.supplyApy)}, borrow APY ${pct(m.borrowApy)}.` : null,
    m.utilization !== null ? `Utilization ${pct(m.utilization, 1)}.` : null,
    m.supplyUsd !== null ? `${usd(m.supplyUsd)} supplied.` : null,
    'Oracle, rate model and the vaults lending into it.',
  ];
  return {
    m,
    title,
    description: clip(bits.filter(Boolean).join(' '), DESC_MAX),
    chain,
    snapshotAt: data.snapshotAt,
  };
}

export interface ReserveSeo {
  symbol: string;
  title: string;
  description: string;
  snapshotAt: string;
}

export async function getReserveSeo(id: string): Promise<ReserveSeo | null> {
  const hit = await getReserve(id);
  if (!hit) return null;
  const r = hit.reserve;
  if (r.platform !== 'tydro') {
    // Aave v3 on Ethereum and SparkLend: the pool's own name, dated by the block it was read at.
    const s = poolReserveSeo(hit.data, r, chainLabel(r.chainId), { pct, usd });
    return {
      symbol: r.symbol,
      title:
        s.title.length <= TITLE_MAX ? s.title : clip(`${r.symbol} on ${hit.data.name}`, TITLE_MAX),
      description: clip(s.description, DESC_MAX),
      snapshotAt: new Date(hit.data.market.blockTimestamp * 1000).toISOString(),
    };
  }
  const pool = hit.data.name;
  const title =
    [
      `${r.symbol} on ${pool} (Ink): supply and borrow rates`,
      `${r.symbol} on ${pool}: supply and borrow rates`,
    ].find((t) => t.length <= TITLE_MAX) ?? clip(`${r.symbol} reserve on ${pool}`, TITLE_MAX);
  const bits = [
    `${r.symbol} reserve on ${pool}, an Aave v3 market on Ink.`,
    `Supply APY ${pct(r.supplyApy)}, borrow APY ${pct(r.borrowApy)}.`,
    r.totalSuppliedUsd ? `${usd(r.totalSuppliedUsd)} supplied.` : null,
    'Utilization, liquidity and risk parameters.',
  ];
  return {
    symbol: r.symbol,
    title,
    description: clip(bits.filter(Boolean).join(' '), DESC_MAX),
    snapshotAt: hit.data.snapshotAt,
  };
}
