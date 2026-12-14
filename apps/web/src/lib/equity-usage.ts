import 'server-only';
import { getAave } from './aave';
import { getEulerMarkets } from './markets';
import { getMorpho } from './morpho';

/** One lending market or vault that uses a token, with the figures we already hold for it. */
export interface EquityUse {
  venue: 'Morpho' | 'Tydro' | 'Euler';
  href: string;
  /** "NVDAx / USDC" for a Morpho market, the asset symbol for a reserve or vault. */
  name: string;
  /** How the token is used there. */
  role: string;
  chainId: number;
  suppliedUsd: number | null;
  /** Source snapshot time, ISO. */
  asOf: string;
}

export interface EquityUsage {
  rows: EquityUse[];
  /** Rows beyond the cap, not listed. */
  more: number;
}

/**
 * Markets and vaults that take any of these token deployments, matched by chain id and token
 * address against the Morpho, Tydro (Aave v3) and Euler snapshots. Read-only; empty when none.
 */
export async function getEquityUsage(
  deployments: { chainId: number | null; address: string }[],
  cap = 10,
): Promise<EquityUsage> {
  const keys = new Set(
    deployments.flatMap((d) =>
      d.chainId === null ? [] : [`${d.chainId}:${d.address.toLowerCase()}`],
    ),
  );
  if (!keys.size) return { rows: [], more: 0 };
  const [morpho, aave, euler] = await Promise.all([
    getMorpho().catch(() => null),
    getAave().catch(() => null),
    getEulerMarkets().catch(() => null),
  ]);
  const rows: EquityUse[] = [];
  for (const m of morpho?.markets ?? []) {
    const asCollateral = keys.has(`${m.chainId}:${m.collateral.address.toLowerCase()}`);
    const asLoan = keys.has(`${m.chainId}:${m.loan.address.toLowerCase()}`);
    if (!asCollateral && !asLoan) continue;
    rows.push({
      venue: 'Morpho',
      href: `/markets/${m.id}`,
      name: `${m.collateral.symbol} / ${m.loan.symbol}`,
      role: asCollateral ? 'Collateral' : 'Loan token',
      chainId: m.chainId,
      suppliedUsd: m.supplyUsd,
      asOf: morpho!.snapshotAt,
    });
  }
  for (const r of aave?.reserves ?? []) {
    if (!keys.has(`${r.chainId}:${r.asset.toLowerCase()}`)) continue;
    rows.push({
      venue: 'Tydro',
      href: `/markets/aave/${r.id}`,
      name: r.symbol,
      role: r.borrowingEnabled ? 'Reserve, can be supplied and borrowed' : 'Reserve, supply only',
      chainId: r.chainId,
      suppliedUsd: r.totalSuppliedUsd,
      asOf: aave!.snapshotAt,
    });
  }
  for (const r of euler?.rows ?? []) {
    if (!keys.has(`${r.chainId}:${r.assetAddress.toLowerCase()}`)) continue;
    rows.push({
      venue: 'Euler',
      href: `/vaults/${r.slug}`,
      name: r.name,
      role: 'Vault asset',
      chainId: r.chainId,
      suppliedUsd: r.suppliedUsd,
      asOf: euler!.snapshotAt,
    });
  }
  rows.sort((a, b) => (b.suppliedUsd ?? -1) - (a.suppliedUsd ?? -1));
  return { rows: rows.slice(0, cap), more: Math.max(0, rows.length - cap) };
}
