import 'server-only';
import { eulerVaultSlug } from '@bearing/core';
import type { Universe } from './data';
import { getMorpho } from './morpho';
import { getCollateralUse, type CollateralUse, type VaultDetail } from './vault';

export interface EulerUse {
  /** Slug of the Euler lending vault that accepts the token as collateral (a page of ours). */
  slug: string;
  name: string;
  chainId: number;
  loan: string;
  borrowLtv: number;
  liquidationLtv: number;
}

export interface VaultUsage {
  collateral: CollateralUse;
  euler: EulerUse[];
  eulerAt: string | null;
}

/** Share tokens a product is known by on a chain: registry tokens, Avant shares, the Morpho vault. */
function tokenKeys(d: VaultDetail): Set<string> {
  const v = d.summary;
  const out = new Set<string>();
  for (const dep of d.product?.deployments ?? [])
    for (const c of dep.contracts)
      if (['midas.token', 'accountable.shares', 'avant.shares', 'atoma.shares'].includes(c.role))
        out.add(`${dep.chainId}:${c.address.toLowerCase()}`);
  if (v.earn) out.add(`${v.chains[0]}:${v.earn.address.toLowerCase()}`);
  if (v.morpho) out.add(`${v.morpho.chainId}:${v.morpho.address.toLowerCase()}`);
  return out;
}

/**
 * Lending markets that accept the product's token as collateral. Builds on getCollateralUse (the
 * registry tokens) and adds Morpho markets that take a Morpho vault share or an Avant share as
 * collateral, plus Euler lending vaults that list the token as collateral. Each list is empty
 * when there is none; nothing here is a ranking.
 */
export async function getVaultUsage(d: VaultDetail, universe: Universe): Promise<VaultUsage> {
  const keys = tokenKeys(d);
  const [collateral, morpho] = await Promise.all([
    getCollateralUse(d),
    getMorpho().catch(() => null),
  ]);
  const have = new Set(collateral.morpho.map((m) => m.id));
  const extra = (morpho?.markets ?? [])
    .filter(
      (m) => !have.has(m.id) && keys.has(`${m.chainId}:${m.collateral.address.toLowerCase()}`),
    )
    .map((m) => ({
      id: m.id,
      chainId: m.chainId,
      loan: m.loan.symbol,
      collateral: m.collateral.symbol,
      loanAddress: m.loan.address,
      collateralAddress: m.collateral.address,
      lltv: m.lltv,
      borrowApy: m.borrowApy,
      supplyUsd: m.supplyUsd,
      small: m.small,
    }));
  const merged = [...collateral.morpho, ...extra].toSorted(
    (a, b) => (b.supplyUsd ?? 0) - (a.supplyUsd ?? 0),
  );
  const listed = new Set(universe.vaults.map((x) => x.slug));
  const euler: EulerUse[] = [];
  for (const l of universe.euler?.snapshot.vaults ?? []) {
    for (const c of l.collaterals) {
      if (!(c.borrowLtv > 0) || c.ramping) continue;
      if (!keys.has(`${l.chainId}:${c.asset.toLowerCase()}`)) continue;
      const slug = eulerVaultSlug(l.chainId, l.address);
      if (!listed.has(slug)) continue;
      euler.push({
        slug,
        name: l.name ?? l.asset.symbol,
        chainId: l.chainId,
        loan: l.asset.symbol,
        borrowLtv: c.borrowLtv,
        liquidationLtv: c.liquidationLtv,
      });
    }
  }
  return {
    collateral: { ...collateral, morpho: merged },
    euler,
    eulerAt: universe.euler?.fetchedAt ?? null,
  };
}
