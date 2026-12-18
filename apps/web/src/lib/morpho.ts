import 'server-only';
import { PRODUCTS } from '@bearing/registry';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import {
  borrowApyAt,
  curveSamples,
  morphoPriceAt,
  isAdaptiveCurveIrm,
  morphoHistorySnapshotSchema,
  morphoSnapshotSchema,
  supplyApyAt,
  TARGET_UTILIZATION,
  wadToNumber,
  type CurvePoint,
} from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { getUniverse, type Denomination, type VaultSummary } from './data';
import { statedApy } from './house-apy';
import { getDb } from './db';
import { isPublicProduct } from './public-products';
import { oncePerRequest } from './request-memo';

export const MORPHO_API = 'https://api.morpho.org/v0';
export { MARKET_FLOOR_USD };
export { TARGET_UTILIZATION };

export interface MorphoToken {
  address: string;
  symbol: string;
  decimals: number;
  /**
   * USD price: the Read API's (DefiLlama), or on an on-chain row a fallback from Chainlink, an
   * on-chain DEX pool or CoinGecko where the snapshot records one (priceSource). Null when there is none.
   */
  priceUsd: number | null;
  /** ISO time of that price, and where it comes from. Null when unpriced or not recorded. */
  priceAt: string | null;
  priceSource: string | null;
  /** Unit the token is quoted in, from the Read API's tags. Null when not recognisable. */
  denomination: Denomination | null;
  /** Our product, when the token is one we track. */
  product: VaultSummary | null;
}

export interface LeveragedYield {
  /** 1 / (1 - LLTV): the leverage at which the position sits exactly at liquidation. */
  maxLeverage: number;
  collateralYield: number | null;
  netApyAtMax: number | null;
  /** Why netApyAtMax is null. */
  reason: string | null;
}

export interface HistoryPoint {
  t: number;
  utilization: number | null;
  borrowApy: number | null;
  supplyApy: number | null;
}

export interface MorphoMarket {
  /** URL id: `${chainId}-${marketId}`. */
  id: string;
  chainId: number;
  marketId: string;
  loan: MorphoToken;
  collateral: MorphoToken;
  lltv: number;
  oracle: string;
  irm: string;
  /** 'adaptive-curve' only for IRM addresses verified on-chain. */
  irmKind: 'adaptive-curve' | 'none' | 'unverified';
  createdAt: number | null;
  fee: number;
  /** Per-second rate at 90% utilization, as a plain number. */
  rateAtTarget: number;
  /** Totals in loan-token units. */
  supplyAssets: number;
  borrowAssets: number;
  utilization: number | null;
  supplyUsd: number | null;
  borrowUsd: number | null;
  /** Supply minus borrow, USD. */
  liquidityUsd: number | null;
  /** ISO time of the loan-token price behind every USD amount of this market. */
  usdAt: string | null;
  /** APYs derived from rate at target with the verified curve, null without a verified IRM. */
  borrowApy: number | null;
  supplyApy: number | null;
  /** Borrow APY at the 90% target, null without a verified IRM. */
  borrowApyAtTarget: number | null;
  indexedBlock: number;
  lastAccrualAt: number;
  leverage: LeveragedYield;
  /** Under MARKET_FLOOR_USD supplied (priced markets only). Rates are not shown in tables. */
  small: boolean;
  /**
   * Exit-liquidity facts, in loan-token units. Null when the snapshot has no liquidity entry for
   * this market or the field is missing.
   * reallocatable: liquidity that vault reallocations could move into this market (Read API rows
   * only; on-chain rows do not compute it).
   * borrowToTarget: how much more would have to be borrowed to reach the 90% target utilization
   * (on Read API rows, after the reallocatable liquidity came in).
   */
  exitLiquidity: { reallocatable: number | null; borrowToTarget: number | null } | null;
  /** True when the totals, fee and rates were read on-chain (an on-chain overlay row). */
  onchain?: boolean;
  /**
   * True when the market was listed from Morpho Blue's CreateMarket logs and createdAt is that
   * log's block time (rows of the on-chain market pipeline), not the Read API's.
   */
  listedOnchain?: boolean;
}

export interface MorphoData {
  markets: MorphoMarket[];
  snapshotAt: string;
  /**
   * Set when market state was read on-chain (Morpho Blue and the IRM) on top of an older API row:
   * the oldest loan-token USD price, the date every USD amount is as old as (older rows without
   * per-token dates: the API row's date).
   */
  apiAt: string | null;
  /**
   * Older on-chain overlay rows: date of the API row that still supplied reallocatable liquidity
   * (baseFetchedAt). Null on API rows and on rows whose exit liquidity was read on-chain.
   */
  liquidityAt: string | null;
  chainsServed: { chainId: number; name: string }[];
  /** Hourly samples per market id; null while no history snapshot exists. */
  history: {
    at: string;
    window: string;
    /** Rebuilt from Morpho Blue reads at hourly blocks rather than taken from the Read API. */
    onchain: boolean;
    byMarket: Map<string, HistoryPoint[]>;
  } | null;
}

type Row = Record<string, unknown>;
async function rows<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await getDb().execute(query)) as unknown as T[];
}

const productSlugByToken = new Map<string, string>(
  PRODUCTS.filter((p) => isPublicProduct(p.slug)).flatMap((p) =>
    p.deployments.flatMap((d) =>
      d.contracts
        .filter((c) => c.role === 'midas.token' || c.role === 'accountable.shares')
        .map((c) => [`${d.chainId}:${c.address.toLowerCase()}`, p.slug] as [string, string]),
    ),
  ),
);

let cached: { at: number; value: MorphoData | null } | null = null;

/** Latest Morpho snapshot mapped to markets. Memoised for 60 s per server process. */
/**
 * Memoises the settled value, never a pending promise: on Cloudflare Workers a promise holds I/O
 * (DB sockets) owned by the request that started it, and another request must not await it.
 * oncePerRequest() shares one load between callers of the same request.
 */
export async function getMorpho(): Promise<MorphoData | null> {
  await connection();
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  return oncePerRequest('getMorpho', async () => {
    const value = await load();
    cached = { at: Date.now(), value };
    return value;
  });
}

export async function getMarket(
  id: string,
): Promise<{ data: MorphoData; market: MorphoMarket } | null> {
  const data = await getMorpho();
  const market = data?.markets.find((m) => m.id === id);
  return data && market ? { data, market } : null;
}

function denominationFromTags(tags: string[]): Denomination | null {
  const t = new Set(tags.map((x) => x.toLowerCase()));
  if (t.has('btc')) return 'BTC';
  if (t.has('eth')) return 'ETH';
  if (t.has('eur')) return 'EUR';
  if (t.has('xau')) return 'XAU';
  if (t.has('stablecoin')) return 'USD';
  return null;
}

async function load(): Promise<MorphoData | null> {
  const [snapRow, histRow] = await Promise.all([
    rows<{ payload: unknown }>(sql`
      select payload from api_snapshots where source = 'morpho' order by fetched_at desc limit 1`),
    rows<{ payload: unknown }>(sql`
      select payload from api_snapshots where source = 'morpho:history' order by fetched_at desc limit 1`),
  ]);
  if (!snapRow[0]) return null;
  const snap = morphoSnapshotSchema.parse(snapRow[0].payload);
  // A price without its own time is as old as the API row it came with.
  const priceFallbackAt = String(snap.baseFetchedAt ?? snap.fetchedAt);
  const hist = histRow[0] ? morphoHistorySnapshotSchema.safeParse(histRow[0].payload) : null;

  const universe = await getUniverse();
  const bySlug = new Map(universe.vaults.map((v) => [v.slug, v]));
  // Nest share tokens (one address on every chain Nest names), Ember's and savings tokens read on-chain:
  // not registry contracts.
  const nestByToken = new Map<string, VaultSummary>(
    universe.vaults.flatMap((v) =>
      v.nest
        ? v.nest.chains.map((c): [string, VaultSummary] => [
            `${c}:${v.nest!.address.toLowerCase()}`,
            v,
          ])
        : v.ember
          ? v.ember.chains.map((c): [string, VaultSummary] => [
              `${c.chainId}:${c.token.toLowerCase()}`,
              v,
            ])
          : v.onchain
            ? [
                [`${v.onchain.chainId}:${v.onchain.address.toLowerCase()}`, v] as [
                  string,
                  VaultSummary,
                ],
              ]
            : v.wildcat
              ? [[`${v.wildcat.chainId}:${v.wildcat.address}`, v] as [string, VaultSummary]]
              : [],
    ),
  );

  const token = (chainId: number, address: string): MorphoToken => {
    const key = `${chainId}:${address.toLowerCase()}`;
    const t = snap.tokens[key];
    const slug = productSlugByToken.get(key);
    const priced = t?.price?.price ?? null;
    return {
      address,
      symbol: t?.meta?.symbol ?? `${address.slice(0, 6)}…`,
      decimals: t?.meta?.decimals ?? 18,
      priceUsd: priced,
      priceAt: priced === null ? null : (morphoPriceAt(t, priceFallbackAt) ?? null),
      priceSource: priced === null ? null : (t?.priceSource ?? null),
      denomination: denominationFromTags(t?.meta?.tags ?? []),
      product: slug ? (bySlug.get(slug) ?? null) : (nestByToken.get(key) ?? null),
    };
  };

  const markets = snap.markets.map((m): MorphoMarket => {
    const { config: c, state: s } = m;
    const loan = token(c.chain_id, c.loan_token);
    const collateral = token(c.chain_id, c.collateral_token);
    const scale = 10 ** loan.decimals;
    const supplyAssets = Number(s.total_supply_assets) / scale;
    const borrowAssets = Number(s.total_borrow_assets) / scale;
    const utilization = supplyAssets > 0 ? Math.min(1, borrowAssets / supplyAssets) : null;
    const usdOf = (v: number) => (loan.priceUsd === null ? null : v * loan.priceUsd);
    const irmKind = /^0x0+$/.test(c.irm_address)
      ? 'none'
      : isAdaptiveCurveIrm(c.chain_id, c.irm_address)
        ? 'adaptive-curve'
        : 'unverified';
    const rateAtTarget = wadToNumber(s.rate_at_target_per_second_wad);
    const fee = wadToNumber(s.fee_wad);
    const curve = irmKind === 'adaptive-curve';
    const borrowApy = curve && utilization !== null ? borrowApyAt(utilization, rateAtTarget) : null;
    const lltv = wadToNumber(c.lltv_wad);

    return {
      id: `${c.chain_id}-${c.market_id}`,
      chainId: c.chain_id,
      marketId: c.market_id,
      loan,
      collateral,
      lltv,
      oracle: c.oracle_address,
      irm: c.irm_address,
      irmKind,
      createdAt: c.creation_timestamp ?? null,
      fee,
      rateAtTarget,
      supplyAssets,
      borrowAssets,
      utilization,
      supplyUsd: usdOf(supplyAssets),
      borrowUsd: usdOf(borrowAssets),
      liquidityUsd: usdOf(Math.max(0, supplyAssets - borrowAssets)),
      usdAt: loan.priceAt,
      borrowApy,
      supplyApy: curve && utilization !== null ? supplyApyAt(utilization, rateAtTarget, fee) : null,
      borrowApyAtTarget: curve ? borrowApyAt(TARGET_UTILIZATION, rateAtTarget) : null,
      indexedBlock: Number(s.last_indexed_block),
      lastAccrualAt: s.last_accrual_timestamp,
      leverage: leveragedYield(lltv, collateral, loan, borrowApy),
      small: usdOf(supplyAssets) !== null && usdOf(supplyAssets)! < MARKET_FLOOR_USD,
      exitLiquidity: exitLiquidityOf(m.liquidity, scale),
      onchain: snap.origin === 'onchain',
      listedOnchain: snap.source === 'morpho-blue-onchain',
    };
  });
  markets.sort((a, b) => (b.supplyUsd ?? -1) - (a.supplyUsd ?? -1));

  const byMarket = new Map<string, HistoryPoint[]>();
  if (hist?.success) {
    for (const m of hist.data.markets) {
      const cfg = markets.find((x) => x.chainId === m.chain_id && x.marketId === m.market_id);
      const scale = 10 ** (cfg?.loan.decimals ?? 18);
      byMarket.set(
        `${m.chain_id}-${m.market_id}`,
        m.points.map((p) => {
          const supply = Number(p.total_supply_assets) / scale;
          const borrow = Number(p.total_borrow_assets) / scale;
          return {
            t: p.timestamp,
            utilization: supply > 0 ? Math.min(1, borrow / supply) : null,
            borrowApy: p.borrow_apy,
            supplyApy: p.supply_apy,
          };
        }),
      );
    }
  }

  return {
    markets,
    snapshotAt: snap.fetchedAt,
    apiAt:
      snap.origin === 'onchain'
        ? String(snap.loanPriceAsOf ?? snap.priceAsOf ?? snap.baseFetchedAt ?? snap.fetchedAt)
        : null,
    liquidityAt:
      snap.origin === 'onchain' && !snap.liquidityOnchain
        ? String(snap.baseFetchedAt ?? snap.fetchedAt)
        : null,
    chainsServed: snap.chains.map((c) => ({ chainId: c.chain_id, name: c.name })),
    history: hist?.success
      ? {
          at: hist.data.fetchedAt,
          window: hist.data.apyWindow,
          onchain: hist.data.origin === 'onchain',
          byMarket,
        }
      : null,
  };
}

/** Raw liquidity entry to loan-token units. borrow_amount_to_target_utilization is read loosely. */
function exitLiquidityOf(liq: unknown, scale: number): MorphoMarket['exitLiquidity'] {
  if (!liq || typeof liq !== 'object') return null;
  const o = liq as Record<string, unknown>;
  const conv = (v: unknown) => {
    if (typeof v !== 'string' && typeof v !== 'number') return null;
    const n = Number(v) / scale;
    return Number.isFinite(n) ? n : null;
  };
  return {
    reallocatable: conv(o.reallocatable_liquidity),
    borrowToTarget: conv(o.borrow_amount_to_target_utilization),
  };
}

/**
 * Net APY at the leverage where the position sits exactly at its LLTV:
 *   L x collateral yield - (L - 1) x borrow APY, with L = 1 / (1 - LLTV).
 * Only when both legs are quoted in the same unit, because the collateral's yield is in its own
 * denomination (a BTC product earns BTC) while the borrow cost is in the loan asset.
 */
function leveragedYield(
  lltv: number,
  collateral: MorphoToken,
  loan: MorphoToken,
  borrowApy: number | null,
): LeveragedYield {
  const maxLeverage = lltv < 1 ? 1 / (1 - lltv) : Number.POSITIVE_INFINITY;
  const none = (reason: string): LeveragedYield => ({
    maxLeverage,
    collateralYield: collateral.product ? statedApy(collateral.product) : null,
    netApyAtMax: null,
    reason,
  });
  const p = collateral.product;
  if (!p) return none('The collateral is not a token we track, so we have no yield for it.');
  if (loan.product) return none('The loan asset is also one of our products.');
  const yieldApy = statedApy(p);
  if (yieldApy === null) return none(`No net APY for ${p.name} yet.`);
  if (borrowApy === null) return none('No verified rate model or no supply in this market.');
  if (!loan.denomination || loan.denomination !== p.denomination) {
    return none(
      `${p.name} yields in ${p.denomination} and the loan is ${loan.symbol} (${loan.denomination ?? 'unrecognised unit'}), so the two legs cannot be netted.`,
    );
  }
  if (!Number.isFinite(maxLeverage)) return none('LLTV is 100%.');
  return {
    maxLeverage,
    collateralYield: yieldApy,
    netApyAtMax: maxLeverage * yieldApy - (maxLeverage - 1) * borrowApy,
    reason: null,
  };
}

/** Curve samples for the chart, computed here so the client bundle never needs the curve code. */
/** Our product behind a token address on a chain, when the token is one we track. */
export function productSlugForToken(chainId: number, address: string): string | null {
  return productSlugByToken.get(`${chainId}:${address.toLowerCase()}`) ?? null;
}

export function curveFor(m: MorphoMarket): CurvePoint[] | null {
  return m.irmKind === 'adaptive-curve' ? curveSamples(m.rateAtTarget, m.fee) : null;
}
