import 'server-only';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { getUniverse } from './data';

/**
 * Euler v2 lending vaults as markets, read from the euler:vaults snapshot that getUniverse()
 * already loads (no query of its own). A vault is a lending vault when it accepts at least one
 * collateral with a borrow LTV above zero; the indexer has already left out deprecated and
 * non-lending vaults.
 */
export interface EulerMarketRow {
  /** Vault page slug, also the row key. */
  slug: string;
  chainId: number;
  /** Vault contract address. */
  address: string;
  name: string;
  assetSymbol: string;
  assetAddress: string;
  entity: string | null;
  supplyApy: number | null;
  borrowApy: number | null;
  utilization: number | null;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  liquidityUsd: number | null;
  /** Highest borrow LTV among accepted collaterals. */
  maxBorrowLtv: number;
  collateralSymbols: string[];
  small: boolean;
}

export interface EulerMarkets {
  rows: EulerMarketRow[];
  snapshotAt: string;
}

export async function getEulerMarkets(): Promise<EulerMarkets | null> {
  const { vaults } = await getUniverse();
  const rows: EulerMarketRow[] = [];
  let snapshotAt: string | null = null;
  for (const v of vaults) {
    const e = v.euler;
    if (!e) continue;
    snapshotAt = e.fetchedAt;
    const accepted = e.collaterals.filter((c) => c.borrowLtv > 0);
    rows.push({
      slug: v.slug,
      chainId: e.chainId,
      address: e.address,
      name: e.name,
      assetSymbol: e.asset.symbol,
      assetAddress: e.asset.address,
      entity: e.entity?.name ?? null,
      supplyApy: e.supplyApy,
      borrowApy: e.borrowApy,
      utilization: e.utilization,
      suppliedUsd: e.tvlUsd,
      borrowedUsd: e.totalBorrowsUsd,
      liquidityUsd: e.cashUsd,
      maxBorrowLtv: accepted.reduce((m, c) => Math.max(m, c.borrowLtv), 0),
      collateralSymbols: [
        ...new Set(accepted.map((c) => c.symbol).filter((s): s is string => !!s)),
      ],
      small: (e.tvlUsd ?? 0) < MARKET_FLOOR_USD,
    });
  }
  if (!snapshotAt) return null;
  return {
    rows: rows.toSorted((a, b) => (b.suppliedUsd ?? 0) - (a.suppliedUsd ?? 0)),
    snapshotAt,
  };
}
