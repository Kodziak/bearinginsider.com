import 'server-only';
import type {
  AaveReserveDto,
  CompoundMarketDto,
  CurvanceMarketDto,
  EulerMarketDto,
  MarketDto,
  MorphoMarketDto,
  TydroReserveDto,
} from '@bearing/core/api';
import { getAaveMarkets, type AaveReserveRow } from '@/lib/aave';
import { getCompound, type CometRow } from '@/lib/compound';
import { getCurvance, type CurvanceRow } from '@/lib/curvance';
import { getEulerMarkets, type EulerMarketRow } from '@/lib/markets';
import { chainLabel } from '@/lib/format';
import { getMorpho, type MorphoMarket, type MorphoToken } from '@/lib/morpho';
import { SITE_URL } from '@/lib/site';
import { fin, round } from './http';
import { apiId, toIso } from './guards';
import { applyLicence, type FieldRule, type SourceTag } from '@bearing/core/api';
import { LICENCE, type LicencePolicy, type SourceKey } from './licensing';

const token = (t: MorphoToken) => ({
  address: t.address,
  symbol: t.symbol,
  decimals: t.decimals,
  priceUsd: fin(t.priceUsd),
  productSlug: t.product?.slug ?? null,
});

/** Morpho stores seconds in some snapshots and ms in others. */
const epoch = (n: number | null | undefined) =>
  n === null || n === undefined ? null : toIso(n > 1e12 ? n : n * 1000);

/**
 * Where a Morpho token's USD price came from, as a licence source: Chainlink and a market oracle
 * priced in a Chainlink loan price are on-chain; CoinGecko and the Read API are gated.
 */
export function morphoPriceSourceKey(priceSource: string | null | undefined): SourceKey {
  const s = priceSource ?? '';
  // Chainlink feeds and DEX pools read by the indexer ("Uniswap v3 EURCV/USDC pool 0x… on Ethereum").
  if (s.startsWith('Chainlink') || s.startsWith('Uniswap') || s.startsWith('Curve '))
    return 'on-chain';
  if (s.startsWith('Morpho market oracle')) {
    const loan = s.slice(s.indexOf('×') + 1).trim();
    return morphoPriceSourceKey(loan);
  }
  if (s.startsWith('CoinGecko')) return 'coingecko';
  return 'morpho-api';
}

/**
 * Morpho market rules per row. The market parameters (LLTV, oracle, IRM) are the immutable
 * on-chain parameters of the market id. Totals, fee, rates and the block are on-chain on an
 * on-chain overlay row, else from the Read API. USD amounts also carry the loan token's price
 * source; the collateral price its own. createdAt comes from the Read API's market list.
 */
export function morphoRules(m: MorphoMarket): FieldRule[] {
  const state: SourceKey = m.onchain ? 'on-chain' : 'morpho-api';
  const loanPrice = morphoPriceSourceKey(m.loan.priceSource);
  const collPrice = morphoPriceSourceKey(m.collateral.priceSource);
  const rule = (path: string, sources: SourceKey[]): FieldRule => ({
    path,
    sources: [...new Set(sources)],
  });
  return [
    rule('createdAt', ['morpho-api']),
    ...[
      'fee',
      'supplyAssets',
      'borrowAssets',
      'utilization',
      'supplyApy',
      'borrowApy',
      'borrowApyAtTarget',
      'indexedBlock',
      'lastAccrualAt',
    ].map((p) => rule(p, [state])),
    ...['supplyUsd', 'borrowUsd', 'liquidityUsd'].map((p) => rule(p, [state, loanPrice])),
    rule('loan.priceUsd', [loanPrice]),
    rule('collateral.priceUsd', [collPrice]),
    ...['lltv', 'oracle', 'irm', 'irmKind'].map((p) => rule(p, ['on-chain'])),
  ];
}

/** The rules of a Read API row: every figure from the API. */
const MORPHO_RULES: FieldRule[] = morphoRules({
  onchain: false,
  loan: { priceSource: null },
  collateral: { priceSource: null },
} as MorphoMarket);

const TYDRO_RULES: FieldRule[] = [
  ...[
    'supplyUsd',
    'borrowUsd',
    'liquidityUsd',
    'totalSupplied',
    'totalBorrowed',
    'utilization',
    'supplyApy',
    'borrowApy',
    'ltv',
    'liquidationThreshold',
    'liquidationBonus',
    'reserveFactor',
    'supplyCap',
    'borrowCap',
    'rateModel',
  ].map((path): FieldRule => ({ path, sources: ['on-chain'] })),
  { path: 'incentivesSupplyApr', sources: ['merkl'] },
  { path: 'incentivesBorrowApr', sources: ['merkl'] },
  { path: 'points', sources: ['merkl'], blank: [] },
];

/** Aave v3 pools on Ethereum and SparkLend: the same on-chain reads and Merkl rewards as Tydro. */
const AAVE_RULES: FieldRule[] = [...TYDRO_RULES, { path: 'debtCeilingUsd', sources: ['on-chain'] }];

/** Compound v3: every figure is read from the Comet and its price feeds on-chain. */
const COMPOUND_RULES: FieldRule[] = [
  ...[
    'supplyUsd',
    'borrowUsd',
    'liquidityUsd',
    'totalSupplied',
    'totalBorrowed',
    'utilization',
    'supplyApy',
    'borrowApy',
    'supplyApr',
    'borrowApr',
    'baseBorrowMin',
    'base.priceUsd',
    'rateModel',
  ].map((path): FieldRule => ({ path, sources: ['on-chain'] })),
  { path: 'collaterals', sources: ['on-chain'], blank: [] },
];

/**
 * Euler rules per row. Totals, rates, utilization and LTVs are read from the vault contract on an
 * on-chain row, else they are Euler's API figures (withheld while its terms do not allow reuse).
 * USD amounts also carry the price source: the vault's oracle router and Chainlink are on-chain,
 * a CoinGecko fallback is coingecko. Name and curator come from Euler's labels, as before.
 */
export function eulerRules(r: Pick<EulerMarketRow, 'onchain' | 'priceSource'>): FieldRule[] {
  const state: SourceKey = r.onchain ? 'on-chain' : 'euler-api';
  const usd: SourceKey[] =
    r.onchain && /coingecko/i.test(r.priceSource ?? '') ? [state, 'coingecko'] : [state];
  return [
    ...['supplyUsd', 'borrowUsd', 'liquidityUsd'].map((path): FieldRule => ({
      path,
      sources: usd,
    })),
    ...['utilization', 'supplyApy', 'borrowApy', 'maxBorrowLtv'].map((path): FieldRule => ({
      path,
      sources: [state],
    })),
  ];
}

/** The rules of an API row: every figure from Euler's API. */
const EULER_RULES: FieldRule[] = eulerRules({ onchain: false, priceSource: null });

/** Curvance: market manager and cToken reads, prices from Curvance's OracleManager on-chain. */
const CURVANCE_RULES: FieldRule[] = [
  'supplyUsd',
  'borrowUsd',
  'liquidityUsd',
  'utilization',
  'supplyApy',
  'borrowApy',
  'supplyApr',
  'borrowApr',
  'totalAssets',
  'debt',
  'debtCap',
  'interestFee',
  'maxLtv',
  'liquidationLtv',
  'hardLiquidationLtv',
  'liquidationBonus',
  'liquidationBonusMax',
  'closeFactor',
  'collateralCap',
  'token.asset.priceUsd',
  'collateral.asset.priceUsd',
].map((path): FieldRule => ({ path, sources: ['on-chain'] }));

const RULES: Record<MarketDto['protocol'], FieldRule[]> = {
  morpho: MORPHO_RULES,
  tydro: TYDRO_RULES,
  aave: AAVE_RULES,
  spark: AAVE_RULES,
  compound: COMPOUND_RULES,
  euler: EULER_RULES,
  curvance: CURVANCE_RULES,
};

export interface LicensedMarket {
  dto: MarketDto;
  sources: SourceKey[];
  gated: SourceKey[];
}

/** Withheld and sources of a market row, ready for the meta of the response. */
export function licenseMarket(
  m: MarketDto,
  policy: LicencePolicy = LICENCE,
  rules: FieldRule[] = RULES[m.protocol],
): LicensedMarket {
  const r = applyLicence(m, rules, policy);
  const dto = { ...r.row, withheld: r.withheld, sources: r.sources as SourceTag[] } as MarketDto;
  return { dto, sources: r.sources.map((s) => s.source), gated: r.gated };
}

/** A Morpho market, licensed by where each of its figures came from. */
export function licenseMorphoMarket(
  m: MorphoMarket,
  policy: LicencePolicy = LICENCE,
): LicensedMarket {
  return licenseMarket(rawMorphoMarket(m), policy, morphoRules(m));
}

/** An Euler vault as a market, licensed by where each of its figures came from. */
export function licenseEulerMarket(
  r: EulerMarketRow,
  policy: LicencePolicy = LICENCE,
): LicensedMarket {
  return licenseMarket(rawEulerMarket(r), policy, eulerRules(r));
}

export function morphoMarketDto(m: MorphoMarket, policy: LicencePolicy = LICENCE): MorphoMarketDto {
  return licenseMorphoMarket(m, policy).dto as MorphoMarketDto;
}

export function rawMorphoMarket(m: MorphoMarket): MorphoMarketDto {
  return {
    id: apiId(m.id),
    protocol: 'morpho',
    chainId: m.chainId,
    chain: chainLabel(m.chainId),
    url: `${SITE_URL}/markets/${m.id}`,
    marketId: m.marketId,
    loan: token(m.loan),
    collateral: token(m.collateral),
    lltv: round(m.lltv, 6),
    oracle: m.oracle,
    irm: m.irm,
    irmKind: m.irmKind,
    createdAt: epoch(m.createdAt),
    fee: round(m.fee, 6),
    supplyAssets: fin(m.supplyAssets),
    borrowAssets: fin(m.borrowAssets),
    supplyUsd: round(m.supplyUsd, 0),
    borrowUsd: round(m.borrowUsd, 0),
    liquidityUsd: round(m.liquidityUsd, 0),
    utilization: round(m.utilization, 6),
    supplyApy: round(m.supplyApy, 6),
    borrowApy: round(m.borrowApy, 6),
    borrowApyAtTarget: round(m.borrowApyAtTarget, 6),
    small: m.small,
    indexedBlock: m.indexedBlock,
    lastAccrualAt: epoch(m.lastAccrualAt || null),
    withheld: [],
    sources: [],
  };
}

export function aaveReserveDto(
  r: AaveReserveRow,
  policy: LicencePolicy = LICENCE,
): TydroReserveDto {
  return licenseMarket(rawAaveReserve(r), policy).dto as TydroReserveDto;
}

/** Fields every Aave v3 style reserve has, Tydro or not. */
function reserveFields(r: AaveReserveRow) {
  return {
    id: apiId(r.id),
    chainId: r.chainId,
    chain: chainLabel(r.chainId),
    url: `${SITE_URL}/markets/aave/${r.id}`,
    asset: { address: r.asset, symbol: r.symbol, decimals: r.decimals, priceUsd: fin(r.priceUsd) },
    supplyUsd: round(r.totalSuppliedUsd, 0),
    borrowUsd: round(r.totalBorrowedUsd, 0),
    liquidityUsd: round(r.liquidityUsd, 0),
    totalSupplied: fin(r.totalSupplied),
    totalBorrowed: fin(r.totalBorrowed),
    utilization: round(r.utilization, 6),
    /** Variable rates, per-second compounding, without incentives. */
    supplyApy: round(r.supplyApy, 6),
    borrowApy: round(r.borrowApy, 6),
    incentivesSupplyApr: round(r.incentivesApr, 6),
    incentivesBorrowApr: round(r.incentivesBorrowApr, 6),
    ltv: round(r.ltv, 4),
    liquidationThreshold: round(r.liquidationThreshold, 4),
    liquidationBonus: round(r.liquidationBonus, 4),
    reserveFactor: round(r.reserveFactor, 4),
    supplyCap: fin(r.supplyCap),
    borrowCap: fin(r.borrowCap),
    flags: {
      active: r.isActive,
      frozen: r.isFrozen,
      paused: r.isPaused,
      borrowingEnabled: r.borrowingEnabled,
      usableAsCollateral: r.usageAsCollateralEnabled,
    },
    contracts: {
      aToken: r.aToken,
      variableDebtToken: r.variableDebtToken,
      oracleSource: r.oracleSource,
    },
    rateModel: r.irm
      ? {
          strategy: r.irm.strategy,
          optimalUsageRatio: r.irm.optimalUsageRatio,
          baseVariableBorrowRate: r.irm.baseVariableBorrowRate,
          variableRateSlope1: r.irm.variableRateSlope1,
          variableRateSlope2: r.irm.variableRateSlope2,
        }
      : null,
    points: [
      ...r.supplyPoints.map((p) => ({
        side: 'supply' as const,
        name: p.name,
        symbol: p.symbol,
        url: p.url,
      })),
      ...r.borrowPoints.map((p) => ({
        side: 'borrow' as const,
        name: p.name,
        symbol: p.symbol,
        url: p.url,
      })),
    ],
    small: r.small,
    withheld: [] as string[],
    sources: [] as SourceTag[],
  };
}

export function rawAaveReserve(r: AaveReserveRow): TydroReserveDto {
  return {
    ...reserveFields(r),
    protocol: 'tydro',
    historyUrl: `${SITE_URL}/api/v1/markets/aave/${apiId(r.id)}/history`,
  };
}

/** A reserve of an Aave v3 pool on Ethereum or of SparkLend. */
export function rawAavePoolReserve(r: AaveReserveRow): AaveReserveDto {
  return {
    ...reserveFields(r),
    protocol: r.platform === 'spark' ? 'spark' : 'aave',
    pool: r.marketKey,
    poolName: r.marketName,
    debtCeilingUsd: round(r.debtCeilingUsd, 0),
    borrowableInIsolation: r.borrowableInIsolation ?? null,
  };
}

export function rawCometMarket(m: CometRow): CompoundMarketDto {
  return {
    id: apiId(m.id),
    protocol: 'compound',
    chainId: m.chainId,
    chain: chainLabel(m.chainId),
    url: `${SITE_URL}/markets/compound/${m.id}`,
    comet: m.comet,
    name: m.name,
    symbol: m.symbol,
    base: {
      address: m.base.address,
      symbol: m.base.symbol,
      decimals: m.base.decimals,
      priceUsd: fin(m.base.priceUsd),
    },
    supplyUsd: round(m.totalSuppliedUsd, 0),
    borrowUsd: round(m.totalBorrowedUsd, 0),
    liquidityUsd: round(m.liquidityUsd, 0),
    totalSupplied: fin(m.totalSupplied),
    totalBorrowed: fin(m.totalBorrowed),
    utilization: round(m.utilization, 6),
    supplyApy: round(m.supplyApy, 6),
    borrowApy: round(m.borrowApy, 6),
    supplyApr: round(m.supplyApr, 6),
    borrowApr: round(m.borrowApr, 6),
    baseBorrowMin: fin(m.baseBorrowMin),
    paused: m.paused,
    rateModel: m.irm,
    collaterals: m.collaterals.map((c) => ({
      asset: c.asset,
      symbol: c.symbol,
      decimals: c.decimals,
      priceUsd: fin(c.priceUsd),
      borrowCollateralFactor: round(c.borrowCollateralFactor, 4),
      liquidateCollateralFactor: round(c.liquidateCollateralFactor, 4),
      liquidationPenalty: round(c.liquidationPenalty, 4),
      supplyCap: fin(c.supplyCap),
      totalSupplied: fin(c.totalSupplied),
      totalSuppliedUsd: round(c.totalSuppliedUsd, 0),
    })),
    carried: m.carried,
    small: m.small,
    withheld: [],
    sources: [],
  };
}

export function rawEulerMarket(r: EulerMarketRow): EulerMarketDto {
  return {
    id: apiId(`${r.chainId}-${r.address.toLowerCase()}`),
    protocol: 'euler',
    chainId: r.chainId,
    chain: chainLabel(r.chainId),
    url: `${SITE_URL}/vaults/${r.slug}`,
    vault: r.address,
    name: r.name,
    asset: { address: r.assetAddress, symbol: r.assetSymbol },
    entity: r.entity,
    supplyUsd: round(r.suppliedUsd, 0),
    borrowUsd: round(r.borrowedUsd, 0),
    liquidityUsd: round(r.liquidityUsd, 0),
    utilization: round(r.utilization, 6),
    supplyApy: round(r.supplyApy, 6),
    borrowApy: round(r.borrowApy, 6),
    maxBorrowLtv: round(r.maxBorrowLtv, 4),
    collateralSymbols: r.collateralSymbols,
    small: r.small,
    withheld: [],
    sources: [],
  };
}

const curvanceToken = (t: CurvanceRow['token']) => ({
  address: t.address,
  asset: {
    address: t.asset.address,
    symbol: t.asset.symbol,
    decimals: t.asset.decimals,
    priceUsd: fin(t.asset.priceUsd),
  },
});

export function rawCurvanceMarket(r: CurvanceRow, blockNumber: number): CurvanceMarketDto {
  const t = r.token;
  const c = r.collateral;
  return {
    id: apiId(r.id),
    protocol: 'curvance',
    chainId: r.chainId,
    chain: chainLabel(r.chainId),
    url: `${SITE_URL}/markets/curvance/${r.id}`,
    market: r.market.name,
    manager: r.market.manager,
    token: curvanceToken(t),
    collateral: curvanceToken(c),
    state: r.state,
    supplyUsd: round(r.suppliedUsd, 0),
    borrowUsd: round(r.borrowedUsd, 0),
    liquidityUsd: round(r.liquidityUsd, 0),
    utilization: round(t.utilization, 6),
    supplyApy: round(t.supplyApy, 6),
    borrowApy: round(t.borrowApy, 6),
    totalAssets: fin(t.totalAssets),
    debt: fin(t.debt),
    debtCap: fin(t.debtCap),
    interestFee: round(t.interestFee, 6),
    borrowApr: round(t.borrowApr, 6),
    supplyApr: round(t.supplyApr, 6),
    maxLtv: round(c.maxLtv, 4),
    liquidationLtv: round(c.liquidationLtv, 4),
    hardLiquidationLtv: round(c.hardLiquidationLtv, 4),
    liquidationBonus: round(c.liquidationBonus, 4),
    liquidationBonusMax: round(c.liquidationBonusMax, 4),
    closeFactor: round(c.closeFactor, 4),
    collateralCap: fin(c.collateralCap),
    expiry: r.market.expiry === null ? null : toIso(r.market.expiry * 1000),
    flags: {
      redeemPaused: r.market.redeemPaused,
      liquidationPaused: r.market.liquidationPaused,
      transferPaused: r.market.transferPaused,
      mintPaused: t.mintPaused,
      borrowPaused: t.borrowPaused,
      collateralizationPaused: c.collateralizationPaused,
    },
    blockNumber,
    carried: r.carried,
    small: r.small,
    withheld: [],
    sources: [],
  };
}

/** Summary figures shared by both protocols, for sorting and filtering the flat list. */
export const marketFacts = (d: MarketDto) => ({
  supply: d.supplyUsd,
  borrow: d.borrowUsd,
  supplyApy: d.supplyApy,
  borrowApy: d.borrowApy,
  utilization: d.utilization,
});

export async function loadMarkets(policy: LicencePolicy = LICENCE) {
  const [morpho, pools, euler, compound, curvance] = await Promise.all([
    getMorpho(),
    getAaveMarkets(),
    getEulerMarkets(),
    getCompound(),
    getCurvance(),
  ]);
  // Tydro: every pool it runs on Ink (Core and Euro), as getAave() joins them.
  const tydro = pools.filter((p) => p.platform === 'tydro');
  const others = pools.filter((p) => p.platform !== 'tydro');
  const licensed = [
    ...(morpho?.markets ?? []).map((m) => licenseMorphoMarket(m, policy)),
    ...tydro.flatMap((p) => p.reserves).map((r) => licenseMarket(rawAaveReserve(r), policy)),
    ...others.flatMap((p) => p.reserves).map((r) => licenseMarket(rawAavePoolReserve(r), policy)),
    ...(compound?.markets ?? []).map((m) => licenseMarket(rawCometMarket(m), policy)),
    ...(euler?.rows ?? []).map((r) => licenseEulerMarket(r, policy)),
    ...(curvance?.rows ?? []).map((r) =>
      licenseMarket(rawCurvanceMarket(r, curvance!.blockNumber), policy),
    ),
  ];
  return {
    morpho,
    pools,
    compound,
    euler,
    curvance,
    licensed,
    // Gated before sorting and filtering, so a withheld figure cannot be recovered from the order.
    items: licensed.map((l) => l.dto),
    // The oldest snapshot among the included sources.
    asOf:
      [
        morpho?.snapshotAt,
        // A pool carried forward from an earlier run is as old as its block.
        ...pools.map((p) =>
          p.carried ? new Date(p.market.blockTimestamp * 1000).toISOString() : p.snapshotAt,
        ),
        euler?.snapshotAt,
        compound?.snapshotAt,
        curvance?.snapshotAt,
      ]
        .filter((x): x is string => !!x)
        .toSorted()[0] ?? null,
  };
}

/** Source line for meta.source of the markets responses. */
export const MARKETS_SOURCE =
  'Morpho Blue read on-chain (market list and createdAt from the Morpho Read API; USD prices from Chainlink and market oracles, else CoinGecko); on-chain Aave v3 reads (Tydro on Ink, Aave on Ethereum, SparkLend); on-chain Compound v3 reads; Euler v2 vaults read on-chain (vault list, names and curators from the Euler Data API; USD prices from each vault’s oracle router and Chainlink, else CoinGecko); on-chain Curvance reads; Merkl incentives';
