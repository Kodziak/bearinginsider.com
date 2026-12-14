import 'server-only';
import type { MarketDto, MorphoMarketDto, TydroReserveDto } from '@bearing/core/api';
import { getAave, type AaveReserveRow } from '@/lib/aave';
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
 * Morpho market figures come from the Read API snapshot. The market parameters (LLTV, oracle, IRM)
 * are the immutable on-chain parameters of the market id, so they stay.
 */
const MORPHO_RULES: FieldRule[] = [
  ...[
    'createdAt',
    'fee',
    'supplyAssets',
    'borrowAssets',
    'supplyUsd',
    'borrowUsd',
    'liquidityUsd',
    'utilization',
    'supplyApy',
    'borrowApy',
    'borrowApyAtTarget',
    'indexedBlock',
    'lastAccrualAt',
    'loan.priceUsd',
    'collateral.priceUsd',
  ].map((path): FieldRule => ({ path, sources: ['morpho-api'] })),
  ...['lltv', 'oracle', 'irm', 'irmKind'].map((path): FieldRule => ({
    path,
    sources: ['on-chain'],
  })),
];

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

export interface LicensedMarket {
  dto: MarketDto;
  sources: SourceKey[];
  gated: SourceKey[];
}

/** Withheld and sources of a market row, ready for the meta of the response. */
export function licenseMarket(m: MarketDto, policy: LicencePolicy = LICENCE): LicensedMarket {
  const r = applyLicence(m, m.protocol === 'morpho' ? MORPHO_RULES : TYDRO_RULES, policy);
  const dto = { ...r.row, withheld: r.withheld, sources: r.sources as SourceTag[] } as MarketDto;
  return { dto, sources: r.sources.map((s) => s.source), gated: r.gated };
}

export function morphoMarketDto(m: MorphoMarket, policy: LicencePolicy = LICENCE): MorphoMarketDto {
  return licenseMarket(rawMorphoMarket(m), policy).dto as MorphoMarketDto;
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

export function rawAaveReserve(r: AaveReserveRow): TydroReserveDto {
  return {
    id: apiId(r.id),
    protocol: 'tydro',
    chainId: r.chainId,
    chain: chainLabel(r.chainId),
    url: `${SITE_URL}/markets/aave/${r.id}`,
    historyUrl: `${SITE_URL}/api/v1/markets/aave/${apiId(r.id)}/history`,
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
  const [morpho, aave] = await Promise.all([getMorpho(), getAave()]);
  const licensed = [
    ...(morpho?.markets ?? []).map((m) => licenseMarket(rawMorphoMarket(m), policy)),
    ...(aave?.reserves ?? []).map((r) => licenseMarket(rawAaveReserve(r), policy)),
  ];
  return {
    morpho,
    aave,
    licensed,
    // Gated before sorting and filtering, so a withheld figure cannot be recovered from the order.
    items: licensed.map((l) => l.dto),
    asOf:
      [morpho?.snapshotAt, aave?.snapshotAt].filter((x): x is string => !!x).toSorted()[0] ?? null,
  };
}
