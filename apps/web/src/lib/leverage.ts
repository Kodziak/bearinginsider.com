import 'server-only';
import { PRODUCTS } from '@bearing/registry';
import { eulerVaultSlug, trailingApy, worstDrawdown } from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import {
  aaveEModePairs,
  getAaveMarkets,
  getReserveHistory,
  TYDRO_KEY,
  type AaveData,
  type AaveReserveRow,
} from './aave';
import { getCompound, type CompoundData } from './compound';
import { getCurvance, type CurvanceData } from './curvance';
import { denominationOfAsset, getUniverse, type Denomination, type VaultSummary } from './data';
import { CATEGORY_LABEL, chainLabel, pct } from './format';
import { statedApy } from './house-apy';
import { productLogo } from './logos';
import { tokenLogo } from './token-logo';
import { getMorpho, type MorphoMarket, type MorphoData } from './morpho';
import { memoized } from './request-memo';
import { getVaultSeries, type VaultDetail } from './vault';
import { oldest } from './as-of';
import { whyNoApy } from './vault-position';

export { MARKET_FLOOR_USD };

/** Venues a loop can be on. Aave and SparkLend are the Aave v3 style pools on Ethereum. */
export type LeverageProtocol =
  'morpho' | 'tydro' | 'euler' | 'aave' | 'spark' | 'compound' | 'curvance';

/** One market where a tracked product can be supplied as collateral against a borrowable asset. */
export interface LeverageRow {
  id: string;
  protocol: LeverageProtocol;
  protocolLabel: string;
  chainId: number;
  /** Market or reserve page on this site. */
  href: string;
  collateral: {
    symbol: string;
    productSlug: string;
    productName: string;
    logo: string | null;
    category: string;
    denomination: Denomination;
    /** Set when the collateral's NAV is more than 1% below its 90-day high. */
    belowHigh?: VaultSummary['belowHigh'];
  };
  loan: { symbol: string; logo: string | null };
  /** How the product is exited, from contract reads; null when we hold nothing. */
  exit: string | null;
  /** Collateral APY by basis. Headline is the product's own net APY. */
  collateralApy: { headline: number | null; d7: number | null; d30: number | null };
  /** What the headline figure is, for the tooltip. */
  headlineWindow: string;
  /** Why the product has no headline APY, in a few words; null when it has one. */
  collateralApyMissing: string | null;
  /** Spot borrow APY, today's rate. */
  borrowApy: number;
  /** Which stored rates belong to the borrowed side: a key of lib/strategy/past.ts. */
  borrowKey: string;
  /** Average borrow APY over stored history, where the venue has any. Null means spot only. */
  borrowAvg: BorrowAvg | null;
  /** Aave style e-mode category the LTV comes from, or null for the reserve's own LTV. */
  eMode: string | null;
  /** Highest LTV the market lets you borrow to. On Morpho this is the LLTV. */
  maxLtv: number;
  /** LTV at which the position can be liquidated. */
  liquidationLtv: number;
  availableUsd: number;
  totalSuppliedUsd: number | null;
  utilization: number | null;
  drawdown: { depth: number; peakAt: string; troughAt: string } | null;
  /** Days spanned by the stored NAV or share-price series behind the drawdown and trailing APYs. */
  historyDays: number | null;
  /** ISO time of the snapshot the market numbers come from. */
  asOf: string;
  /** ISO time the USD amounts (available, supplied) are as old as: the state or the loan price. */
  usdAsOf: string;
  source: string;
}

/** Average borrow APY over a stored window. */
export interface BorrowAvg {
  rate: number;
  /** Days the samples actually span. */
  days: number;
  /** ISO time of the last sample or of the snapshot it came from. */
  asOf: string;
  /** What the figure is, for the tooltip. */
  basis: string;
}

/** A pairing left out because the collateral is not a product we track: the backlog of products to add. */
export interface UntrackedCollateral {
  protocol: LeverageProtocol;
  chainId: number;
  symbol: string;
  address: string;
  loanSymbol: string;
  /** Size of the market (Morpho, Compound), the collateral reserve (Aave style pools) or the lending vault (Euler), USD. */
  supplyUsd: number | null;
  /** Borrowable now against this collateral, USD. */
  liquidityUsd: number | null;
}

export interface HiddenCounts {
  /** Under the $10K floor, or with nothing supplied. */
  floor: number;
  /** Loan asset without a USD price or without a borrow APY. */
  borrowUnknown: number;
  /** Collateral and loan quoted in different units, or a unit we cannot tell. */
  unit: number;
  /** Loan asset is itself a product we track. */
  loanTracked: number;
  /**
   * Aave style pools: collateral or borrowing switched off, frozen or paused, or isolated collateral
   * against a loan not borrowable in isolation. Euler: LTV ramping down. Compound: collateral
   * factor 0, supply cap 0 or supply paused. Curvance: market paused or past maturity, collateral
   * cap 0, or borrows paused.
   */
  disabled: number;
  /** Markets whose collateral is not a product we track, so there is no collateral APY. Not listed. */
  untracked: number;
}

export interface LeverageData {
  rows: LeverageRow[];
  hidden: HiddenCounts;
  /** One entry per left-out pairing; its length equals hidden.untracked. */
  untracked: UntrackedCollateral[];
  morphoAsOf: string | null;
  /** Oldest loan-token USD price behind Morpho USD amounts, on on-chain rows; null on API rows. */
  morphoPricesAt: string | null;
  /** Date of the Morpho hourly history behind the 7-day borrow averages. */
  morphoHistoryAt: string | null;
  tydroAsOf: string | null;
  tydroBlock: number | null;
  eulerAsOf: string | null;
  /** The other on-chain venues behind listed or counted rows: each pool or chain, as of its block. */
  onchainSources: { name: string; asOf: string; block: number }[];
  now: number;
}

const HEADLINE_WINDOW: Record<NonNullable<VaultSummary['apySource']>, string> = {
  'nav-30d': 'annualised 30-day NAV change',
  'accountable-api': 'net APY as reported by Accountable',
  'morpho-api': 'realized APY after fees from the Morpho API',
  'morpho-onchain': 'realized 30-day APY after fees, from share prices read on-chain',
  'share-price-7d': '7-day share-price change, annualised',
  'share-price-30d': '30-day share-price change, annualised',
  'lagoon-api': '30-day performance rate from the Lagoon API, compounded',
  'euler-api': 'current supply rate from the Euler API',
  'euler-onchain': 'current supply rate, read from the vault contract',
  'kamino-api': 'Kamino’s own 30-day APY less the rewards it states, from the Kamino API',
  'kamino-share-price': '30-day tokens-per-share growth, annualised, from daily reads of the vault',
  'upshift-api': 'realised APY over the default window (7 or 30 days) from the Upshift API',
  'nest-api': 'realised 30d APY from the daily share price in the Nest API',
  'ember-api': 'realised 30d APY from the daily share price in the Ember API',
  'wildcat-onchain': 'rate the borrower set, compounded over a year, read from the market contract',
};

/** Product behind a token address: the registry, Avant on Ink, Morpho vault and Nest shares. */
export function productIndex(vaults: VaultSummary[]) {
  const bySlug = new Map(vaults.map((v) => [v.slug, v]));
  const map = new Map<string, VaultSummary>();
  for (const p of PRODUCTS) {
    const v = bySlug.get(p.slug);
    if (!v) continue;
    for (const d of p.deployments) {
      for (const c of d.contracts) {
        if (['midas.token', 'accountable.shares', 'avant.shares'].includes(c.role)) {
          map.set(`${d.chainId}:${c.address.toLowerCase()}`, v);
        }
      }
    }
  }
  // Any other registry share or token contract (products added later get their own roles).
  for (const p of PRODUCTS) {
    const v = bySlug.get(p.slug);
    if (!v) continue;
    for (const d of p.deployments) {
      for (const c of d.contracts) {
        const key = `${d.chainId}:${c.address.toLowerCase()}`;
        if (/\.(token|shares)$/.test(c.role) && !map.has(key)) map.set(key, v);
      }
    }
  }
  for (const v of vaults) {
    // Vault facts that carry their own share token address on one chain.
    for (const f of [v.lagoon, v.upshift] as unknown[]) {
      const o = f as { chainId?: unknown; address?: unknown } | undefined;
      if (typeof o?.chainId === 'number' && typeof o.address === 'string') {
        map.set(`${o.chainId}:${o.address.toLowerCase()}`, v);
      }
    }
    if (v.earn) map.set(`${v.chains[0]}:${v.earn.address.toLowerCase()}`, v);
    if (v.morpho) map.set(`${v.morpho.chainId}:${v.morpho.address.toLowerCase()}`, v);
    if (v.onchain) map.set(`${v.onchain.chainId}:${v.onchain.address.toLowerCase()}`, v);
    if (v.wildcat) map.set(`${v.wildcat.chainId}:${v.wildcat.address}`, v);
    if (v.ember)
      for (const c of v.ember.chains) map.set(`${c.chainId}:${c.token.toLowerCase()}`, v);
    // Nest share tokens have one address on every chain Nest names.
    if (v.nest) for (const c of v.nest.chains) map.set(`${c}:${v.nest.address.toLowerCase()}`, v);
  }
  return (chainId: number, address: string) =>
    map.get(`${chainId}:${address.toLowerCase()}`) ?? null;
}

const live = (r: AaveReserveRow) => r.isActive && !r.isFrozen && !r.isPaused;

const fmtCooldown = (s: number) =>
  s % 86_400 === 0
    ? `${s / 86_400} ${s === 86_400 ? 'day' : 'days'}`
    : s % 3_600 === 0
      ? `${s / 3_600} ${s === 3_600 ? 'hour' : 'hours'}`
      : `${Math.round(s / 60)} min`;

/** Exit terms we can state from contract reads or issuer API fields. Null when we hold none. */
function exitTerms(v: VaultSummary, d: VaultDetail | null): string | null {
  if (v.earn) {
    return v.earn.cooldownSeconds === null
      ? null
      : v.earn.cooldownSeconds === 0
        ? 'No cooldown'
        : `${fmtCooldown(v.earn.cooldownSeconds)} cooldown`;
  }
  if (v.accountable) {
    const a = v.accountable;
    return a.maturesAt ? `Fixed term, matures ${a.maturesAt.slice(0, 10)}` : 'Open-ended';
  }
  if (v.provider === 'midas' && d) {
    const roleOf = new Map(d.contracts.map((c) => [c.address.toLowerCase(), c.role]));
    const cfg = (event: string) =>
      d.config.find((c) => c.event === event && roleOf.get(c.vault) === 'midas.redemption_vault');
    const fee = cfg('SetInstantFee');
    if (!fee) return null;
    return `Instant redemption, fee ${pct(Number(fee.value) / 10_000)}`;
  }
  return null;
}

/** A few products at a time, so one request never opens a flood of queries. */
async function detailsFor(slugs: string[]): Promise<Map<string, VaultDetail | null>> {
  const out = new Map<string, VaultDetail | null>();
  for (let i = 0; i < slugs.length; i += 4) {
    const batch = slugs.slice(i, i + 4);
    const got = await Promise.all(batch.map((s) => getVaultSeries(s).catch(() => null)));
    batch.forEach((s, j) => out.set(s, got[j] ?? null));
  }
  return out;
}

interface Candidate {
  id: string;
  protocol: LeverageProtocol;
  /** Shown as the venue: "Morpho", "Tydro", "Aave v3 Core", "Compound v3". */
  protocolLabel: string;
  chainId: number;
  href: string;
  product: VaultSummary;
  collateralSymbol: string;
  loanSymbol: string;
  loanAddress: string;
  eMode: string | null;
  maxLtv: number;
  liquidationLtv: number;
  borrowApy: number;
  borrowKey: string;
  borrowAvg: BorrowAvg | null;
  availableUsd: number;
  totalSuppliedUsd: number | null;
  utilization: number | null;
  asOf: string;
  usdAsOf?: string;
  source: string;
}

interface Ctx {
  productAt: (chainId: number, address: string) => VaultSummary | null;
  hidden: HiddenCounts;
  untracked: UntrackedCollateral[];
}

const DAY_S = 86_400;
const DAY_MS = 86_400_000;

/** Plain mean of the stored hourly samples; Morpho keeps seven days of them in one snapshot. */
function morphoBorrowAvg(m: MorphoMarket, morpho: MorphoData): BorrowAvg | null {
  const hist = morpho.history;
  const pts = hist?.byMarket.get(m.id);
  if (!hist || !pts) return null;
  const rated = pts.filter((p) => p.borrowApy !== null && Number.isFinite(p.borrowApy));
  if (rated.length < 24) return null;
  const days = (rated.at(-1)!.t - rated[0]!.t) / DAY_S;
  if (days < 1) return null;
  return {
    rate: rated.reduce((a, p) => a + p.borrowApy!, 0) / rated.length,
    days,
    asOf: hist.at,
    basis: `mean of ${rated.length} hourly borrow APY samples over ${days.toFixed(1)} days ${hist.onchain ? 'read on-chain from Morpho Blue' : 'from the Morpho Read API'} (${hist.window})`,
  };
}

/** Time-weighted mean of a reserve's stored borrow APY over the last 30 days (samples are daily, then hourly). */
async function reserveBorrowAvg(
  chainId: number,
  asset: string,
  marketKey: string,
): Promise<BorrowAvg | null> {
  const pts = (await getReserveHistory(chainId, asset, marketKey)).toSorted((a, b) => a.t - b.t);
  const last = pts.at(-1);
  if (!last) return null;
  const from = last.t - 30 * DAY_MS;
  const win = pts.filter((p) => p.t >= from);
  if (win.length < 2) return null;
  let area = 0;
  for (let i = 0; i < win.length - 1; i++) area += win[i]!.borrowApy * (win[i + 1]!.t - win[i]!.t);
  const span = last.t - win[0]!.t;
  if (span < DAY_MS) return null;
  return {
    rate: area / span,
    days: span / DAY_MS,
    asOf: new Date(last.t).toISOString(),
    basis: `time-weighted mean of stored on-chain reserve samples over ${(span / DAY_MS).toFixed(0)} days`,
  };
}

// --- candidate sources -----------------------------------------------------------------------
// One function per venue, each returning Candidate[]. Adding a venue is one more function here and
// one more line in getLeverageData. Aave style e-mode is wired in aaveCandidates.

function morphoCandidates(morpho: MorphoData, { productAt, hidden, untracked }: Ctx): Candidate[] {
  const out: Candidate[] = [];
  for (const m of morpho.markets) {
    const product = m.collateral.product ?? productAt(m.chainId, m.collateral.address);
    if (!product) {
      hidden.untracked++;
      untracked.push({
        protocol: 'morpho',
        chainId: m.chainId,
        symbol: m.collateral.symbol,
        address: m.collateral.address,
        loanSymbol: m.loan.symbol,
        supplyUsd: m.supplyUsd,
        liquidityUsd: m.liquidityUsd,
      });
      continue;
    }
    if (m.supplyAssets <= 0 || m.small) {
      hidden.floor++;
      continue;
    }
    if (m.loan.priceUsd === null || m.borrowApy === null || m.liquidityUsd === null) {
      hidden.borrowUnknown++;
      continue;
    }
    if (m.loan.product ?? productAt(m.chainId, m.loan.address)) {
      hidden.loanTracked++;
      continue;
    }
    if (!m.loan.denomination || m.loan.denomination !== product.denomination) {
      hidden.unit++;
      continue;
    }
    if (!(m.lltv > 0)) continue;
    out.push({
      id: m.id,
      protocol: 'morpho',
      protocolLabel: 'Morpho',
      chainId: m.chainId,
      href: `/markets/${m.id}`,
      product,
      collateralSymbol: m.collateral.symbol,
      loanSymbol: m.loan.symbol,
      loanAddress: m.loan.address,
      eMode: null,
      maxLtv: m.lltv,
      liquidationLtv: m.lltv,
      borrowApy: m.borrowApy,
      borrowKey: `b:morpho:${m.id}`,
      borrowAvg: morphoBorrowAvg(m, morpho),
      availableUsd: m.liquidityUsd,
      totalSuppliedUsd: m.supplyUsd,
      utilization: m.utilization,
      asOf: morpho.snapshotAt,
      // The USD amounts are as old as the loan token's price when that is older than the state.
      usdAsOf: oldest(morpho.snapshotAt, m.usdAt) ?? morpho.snapshotAt,
      source: morpho.apiAt
        ? 'Morpho Blue market state, read on-chain'
        : 'Morpho Read API market state',
    });
  }
  return out;
}

/**
 * One Aave v3 style pool (Tydro, an Aave v3 pool on Ethereum, SparkLend): every collateral and
 * loan reserve pair in it, at the base LTV and, through e-mode, at a category's LTV. Pairs never
 * cross pools.
 */
async function aaveCandidates(
  pool: AaveData,
  { productAt, hidden, untracked }: Ctx,
): Promise<Candidate[]> {
  const out: Candidate[] = [];
  // Tydro's main pool; its Euro pool is read like the Ethereum ones.
  const tydro = pool.key === TYDRO_KEY;
  // Tydro rows keep the snapshot time they always had; other pools use their own block time.
  const asOf = tydro ? pool.snapshotAt : new Date(pool.market.blockTimestamp * 1000).toISOString();
  const protocolLabel = tydro ? 'Tydro' : pool.name;
  const source = tydro
    ? 'Tydro PoolDataProvider, read on-chain'
    : `${pool.name} PoolDataProvider, read on-chain`;
  // Outside Tydro a base LTV under 1% (Horizon lists one at 0.05%) is no loop: treated as 0.
  const minLtv = tydro ? 0 : 0.01;
  const collaterals = pool.reserves.filter(
    (r) => r.usageAsCollateralEnabled && r.ltv > 0 && r.ltv >= minLtv,
  );
  const loans = pool.reserves.filter((r) => r.borrowingEnabled);
  // E-mode: pairs a category allows at its own LTV. On Tydro only for collateral whose own LTV is
  // 0, one row per category (as listed before the other pools were read). Elsewhere also where
  // the category LTV is above the collateral's base LTV, the usual case for correlated assets on
  // Ethereum, and one row per collateral and loan pair: the category with the highest LTV (Aave
  // Core puts sUSDe in over a dozen), which then replaces the base-LTV row of that pair.
  const allPairs = aaveEModePairs(pool).filter((p) =>
    tydro ? !(p.collateral.ltv > 0) : !(p.collateral.ltv >= minLtv) || p.ltv > p.collateral.ltv,
  );
  const pairKey = (c: AaveReserveRow, l: AaveReserveRow) => `${c.id}|${l.id}`;
  const eModePairs = tydro
    ? allPairs
    : [
        ...allPairs
          .reduce((m, p) => {
            const k = pairKey(p.collateral, p.debt);
            const prev = m.get(k);
            if (!prev || p.ltv > prev.ltv) m.set(k, p);
            return m;
          }, new Map<string, (typeof allPairs)[number]>())
          .values(),
      ];
  const inEMode = new Set(tydro ? [] : eModePairs.map((p) => pairKey(p.collateral, p.debt)));

  // Stored borrow history per loan reserve, a few at a time. Only reserves that end up listed.
  const avgs = new Map<string, BorrowAvg | null>();
  const wanted = new Map<string, AaveReserveRow>();
  for (const c of collaterals) {
    if (!productAt(c.chainId, c.asset)) continue;
    for (const l of loans) wanted.set(`${l.chainId}:${l.asset.toLowerCase()}`, l);
  }
  for (const p of eModePairs) {
    if (productAt(p.collateral.chainId, p.collateral.asset)) {
      wanted.set(`${p.debt.chainId}:${p.debt.asset.toLowerCase()}`, p.debt);
    }
  }
  const keys = [...wanted.keys()];
  for (let i = 0; i < keys.length; i += 4) {
    const batch = keys.slice(i, i + 4);
    const got = await Promise.all(
      batch.map((k) => {
        const l = wanted.get(k)!;
        return reserveBorrowAvg(l.chainId, l.asset, l.marketKey).catch(() => null);
      }),
    );
    batch.forEach((k, j) => avgs.set(k, got[j] ?? null));
  }

  /** One collateral and loan reserve at the given limits; counts what it leaves out. */
  const add = (
    c: AaveReserveRow,
    l: AaveReserveRow,
    limits: { eMode: string | null; categoryId?: number; maxLtv: number; liquidationLtv: number },
  ) => {
    const product = productAt(c.chainId, c.asset);
    if (!product) {
      hidden.untracked++;
      untracked.push({
        protocol: pool.platform,
        chainId: c.chainId,
        symbol: c.symbol,
        address: c.asset,
        loanSymbol: l.symbol,
        supplyUsd: c.totalSuppliedUsd,
        liquidityUsd: l.priceUsd > 0 ? l.availableLiquidity * l.priceUsd : null,
      });
      return;
    }
    if (l.asset.toLowerCase() === c.asset.toLowerCase()) return;
    // Isolated collateral backs only loans the pool marks borrowable in isolation.
    const isolated = c.debtCeilingUsd != null && c.debtCeilingUsd > 0;
    if (!live(c) || !live(l) || (isolated && l.borrowableInIsolation !== true)) {
      hidden.disabled++;
      return;
    }
    if (c.small || l.small) {
      hidden.floor++;
      return;
    }
    if (!(l.priceUsd > 0) || !Number.isFinite(l.borrowApy)) {
      hidden.borrowUnknown++;
      return;
    }
    if (productAt(l.chainId, l.asset)) {
      hidden.loanTracked++;
      return;
    }
    if (denominationOfAsset(l.symbol) !== product.denomination) {
      hidden.unit++;
      return;
    }
    // Liquidity is what the pool holds, further limited by the borrow cap when there is one.
    const room = l.borrowCap === null ? Infinity : Math.max(0, l.borrowCap - l.totalBorrowed);
    out.push({
      id: `${c.id}-${l.id}${limits.categoryId ? `-emode${limits.categoryId}` : ''}`,
      protocol: pool.platform,
      protocolLabel,
      chainId: c.chainId,
      href: `/markets/aave/${c.id}`,
      product,
      collateralSymbol: c.symbol,
      loanSymbol: l.symbol,
      loanAddress: l.asset,
      eMode: limits.eMode,
      maxLtv: limits.maxLtv,
      liquidationLtv: limits.liquidationLtv,
      borrowApy: l.borrowApy,
      borrowKey: `b:reserve:${l.id}`,
      borrowAvg: avgs.get(`${l.chainId}:${l.asset.toLowerCase()}`) ?? null,
      availableUsd: Math.min(l.availableLiquidity, room) * l.priceUsd,
      totalSuppliedUsd: l.totalSuppliedUsd,
      utilization: l.utilization,
      asOf,
      source,
    });
  };

  for (const c of collaterals) {
    for (const l of loans) {
      if (inEMode.has(pairKey(c, l))) continue;
      add(c, l, { eMode: null, maxLtv: c.ltv, liquidationLtv: c.liquidationThreshold });
    }
  }
  for (const p of eModePairs) {
    add(p.collateral, p.debt, {
      eMode: p.label,
      categoryId: p.categoryId,
      maxLtv: p.ltv,
      liquidationLtv: p.liquidationThreshold,
    });
  }
  return out;
}

/**
 * Compound v3: a Comet lends one base asset against several collaterals. A row is a tracked
 * product accepted as collateral, borrowing the base asset up to its borrow collateral factor.
 * We store no Comet rate history, so these rows are spot only.
 */
function compoundCandidates(
  compound: CompoundData,
  { productAt, hidden, untracked }: Ctx,
): Candidate[] {
  const out: Candidate[] = [];
  for (const m of compound.markets) {
    const asOf = new Date(m.blockTimestamp * 1000).toISOString();
    for (const c of m.collaterals) {
      const product = productAt(m.chainId, c.asset);
      if (!product) {
        hidden.untracked++;
        untracked.push({
          protocol: 'compound',
          chainId: m.chainId,
          symbol: c.symbol,
          address: c.asset,
          loanSymbol: m.base.symbol,
          supplyUsd: m.totalSuppliedUsd,
          liquidityUsd: m.liquidityUsd,
        });
        continue;
      }
      if (!(c.borrowCollateralFactor > 0) || c.supplyCap === 0 || m.paused?.supply) {
        hidden.disabled++;
        continue;
      }
      if (m.small || m.totalSupplied <= 0) {
        hidden.floor++;
        continue;
      }
      if (m.liquidityUsd === null || !Number.isFinite(m.borrowApy)) {
        hidden.borrowUnknown++;
        continue;
      }
      if (productAt(m.chainId, m.base.address)) {
        hidden.loanTracked++;
        continue;
      }
      if (denominationOfAsset(m.base.symbol) !== product.denomination) {
        hidden.unit++;
        continue;
      }
      out.push({
        id: `compound-${m.id}-${c.asset.toLowerCase()}`,
        protocol: 'compound',
        protocolLabel: 'Compound v3',
        chainId: m.chainId,
        href: `/markets/compound/${m.id}`,
        product,
        collateralSymbol: c.symbol,
        loanSymbol: m.base.symbol,
        loanAddress: m.base.address,
        eMode: null,
        maxLtv: c.borrowCollateralFactor,
        liquidationLtv: c.liquidateCollateralFactor,
        borrowApy: m.borrowApy,
        borrowKey: `b:compound:${m.id}`,
        borrowAvg: null,
        availableUsd: m.liquidityUsd,
        totalSuppliedUsd: m.totalSuppliedUsd,
        utilization: m.utilization,
        asOf,
        source: 'Compound v3 Comet, read on-chain',
      });
    }
  }
  return out;
}

/**
 * Curvance: an isolated market lends one token against the other. A row is a tracked product
 * posted as collateral, borrowing the lend token up to the collateral's max LTV. A paused or
 * matured market, or one whose borrows or collateral are closed, is not offered. Spot rates only.
 */
function curvanceCandidates(
  curvance: CurvanceData,
  { productAt, hidden, untracked }: Ctx,
): Candidate[] {
  const out: Candidate[] = [];
  const asOf = new Date(curvance.blockTimestamp * 1000).toISOString();
  for (const r of curvance.rows) {
    const t = r.token;
    const c = r.collateral;
    const product = productAt(r.chainId, c.asset.address);
    if (!product) {
      hidden.untracked++;
      untracked.push({
        protocol: 'curvance',
        chainId: r.chainId,
        symbol: c.asset.symbol,
        address: c.asset.address,
        loanSymbol: t.asset.symbol,
        supplyUsd: r.suppliedUsd,
        liquidityUsd: r.liquidityUsd,
      });
      continue;
    }
    if (r.state === 'paused' || r.state === 'matured' || !r.borrowable) {
      hidden.disabled++;
      continue;
    }
    if (r.small || t.totalAssets <= 0) {
      hidden.floor++;
      continue;
    }
    if (r.liquidityUsd === null || t.borrowApy === null || !Number.isFinite(t.borrowApy)) {
      hidden.borrowUnknown++;
      continue;
    }
    if (productAt(r.chainId, t.asset.address)) {
      hidden.loanTracked++;
      continue;
    }
    if (denominationOfAsset(t.asset.symbol) !== product.denomination) {
      hidden.unit++;
      continue;
    }
    const roomUsd = t.asset.priceUsd === null ? null : r.borrowRoom * t.asset.priceUsd;
    out.push({
      id: `curvance-${r.id}`,
      protocol: 'curvance',
      protocolLabel: 'Curvance',
      chainId: r.chainId,
      href: `/markets/curvance/${r.id}`,
      product,
      collateralSymbol: c.asset.symbol,
      loanSymbol: t.asset.symbol,
      loanAddress: t.asset.address,
      eMode: null,
      maxLtv: c.maxLtv,
      liquidationLtv: c.liquidationLtv,
      borrowApy: t.borrowApy,
      borrowKey: `b:curvance:${r.id}`,
      borrowAvg: null,
      availableUsd: roomUsd === null ? r.liquidityUsd : Math.min(r.liquidityUsd, roomUsd),
      totalSuppliedUsd: r.suppliedUsd,
      utilization: t.utilization,
      asOf,
      source: 'Curvance market contracts, read on-chain',
    });
  }
  return out;
}

/**
 * Euler: a listed lending vault (the loan side) that accepts a product we track as collateral.
 * The collateral sits in its own Euler collateral vault, which holds the product's token.
 * We store no Euler rate history, so these rows are spot only.
 */
function eulerCandidates(
  euler: NonNullable<Awaited<ReturnType<typeof getUniverse>>['euler']>,
  { productAt, hidden, untracked }: Ctx,
): Candidate[] {
  const out: Candidate[] = [];
  const asOf = euler.fetchedAt;
  for (const l of euler.snapshot.vaults) {
    for (const c of l.collaterals) {
      const product = productAt(l.chainId, c.asset);
      if (!product) {
        hidden.untracked++;
        untracked.push({
          protocol: 'euler',
          chainId: l.chainId,
          symbol: c.symbol ?? c.asset,
          address: c.asset,
          loanSymbol: l.asset.symbol,
          supplyUsd: l.tvlUsd,
          liquidityUsd: l.cashUsd,
        });
        continue;
      }
      if (!(c.borrowLtv > 0) || c.ramping) {
        hidden.disabled++;
        continue;
      }
      if (l.borrowApy === null || l.cashUsd === null || l.tvlUsd === null) {
        hidden.borrowUnknown++;
        continue;
      }
      if (productAt(l.chainId, l.asset.address)) {
        hidden.loanTracked++;
        continue;
      }
      if (denominationOfAsset(l.asset.symbol) !== product.denomination) {
        hidden.unit++;
        continue;
      }
      // Borrowable now: the cash the vault holds, further limited by the borrow cap.
      const price = l.totalAssets ? l.tvlUsd / l.totalAssets : 0;
      const room =
        l.borrowCap === null ? Infinity : Math.max(0, l.borrowCap - (l.totalBorrowed ?? 0)) * price;
      out.push({
        id: `euler-${l.chainId}-${l.address}-${c.vault}`,
        protocol: 'euler',
        protocolLabel: 'Euler',
        chainId: l.chainId,
        href: `/vaults/${eulerVaultSlug(l.chainId, l.address)}`,
        product,
        collateralSymbol: c.symbol ?? product.name,
        loanSymbol: l.asset.symbol,
        loanAddress: l.asset.address,
        eMode: null,
        maxLtv: c.borrowLtv,
        liquidationLtv: c.liquidationLtv,
        borrowApy: l.borrowApy,
        borrowKey: `b:euler:${l.chainId}:${l.address.toLowerCase()}`,
        borrowAvg: null,
        availableUsd: Math.min(l.cashUsd, room),
        totalSuppliedUsd: l.tvlUsd,
        utilization: l.utilization,
        asOf,
        source: 'Euler vault contract, read on-chain (rates and collateral LTVs)',
      });
    }
  }
  return out;
}

/**
 * Every market where a tracked product backs a borrow of a same-unit loan asset, with what we need
 * to compute net APY, buffer and max investment at any leverage on the client. Nothing is scored.
 * Shared between isolates: it reads the share price history of every collateral product.
 */
export function getLeverageData(): Promise<LeverageData> {
  return memoized('leverage', loadLeverageData, 2 * 60_000, 30 * 60_000, { shared: true });
}

async function loadLeverageData(): Promise<LeverageData> {
  const [universe, morpho, pools, compound, curvance] = await Promise.all([
    getUniverse(),
    getMorpho(),
    getAaveMarkets(),
    getCompound(),
    getCurvance(),
  ]);
  const aave = pools.find((p) => p.key === TYDRO_KEY) ?? null;
  const others = pools.filter((p) => p.key !== TYDRO_KEY);
  const ctx: Ctx = {
    productAt: productIndex(universe.vaults),
    hidden: { floor: 0, borrowUnknown: 0, unit: 0, loanTracked: 0, disabled: 0, untracked: 0 },
    untracked: [],
  };
  const { hidden } = ctx;

  const found: Candidate[] = [
    ...(morpho ? morphoCandidates(morpho, ctx) : []),
    ...(aave ? await aaveCandidates(aave, ctx) : []),
    ...(universe.euler ? eulerCandidates(universe.euler, ctx) : []),
    ...(await Promise.all(others.map((p) => aaveCandidates(p, ctx)))).flat(),
    ...(compound ? compoundCandidates(compound, ctx) : []),
    ...(curvance ? curvanceCandidates(curvance, ctx) : []),
  ];

  const slugs = [...new Set(found.map((f) => f.product.slug))];
  const details = await detailsFor(slugs);
  const history = new Map(
    slugs.map((s) => {
      const series = details.get(s)?.priceSeries ?? [];
      const dd = worstDrawdown(series);
      const days = series.map((p) => p.day).filter(Number.isFinite);
      return [
        s,
        {
          d7: trailingApy(series, 7),
          d30: trailingApy(series, 30),
          days:
            days.length >= 2 ? Math.round((Math.max(...days) - Math.min(...days)) / DAY_MS) : null,
          drawdown: dd
            ? {
                depth: dd.depth,
                peakAt: new Date(dd.peakAt).toISOString(),
                troughAt: new Date(dd.troughAt).toISOString(),
              }
            : null,
        },
      ] as const;
    }),
  );

  const rows = found.map((f): LeverageRow => {
    const h = history.get(f.product.slug)!;
    return {
      id: f.id,
      protocol: f.protocol,
      protocolLabel: f.protocolLabel,
      chainId: f.chainId,
      href: f.href,
      collateral: {
        symbol: f.collateralSymbol,
        productSlug: f.product.slug,
        productName: f.product.name,
        logo: productLogo(f.product),
        category: CATEGORY_LABEL[f.product.category] ?? f.product.category,
        denomination: f.product.denomination,
        ...(f.product.belowHigh ? { belowHigh: f.product.belowHigh } : {}),
      },
      loan: { symbol: f.loanSymbol, logo: tokenLogo(f.chainId, f.loanAddress) },
      exit: exitTerms(f.product, details.get(f.product.slug) ?? null),
      collateralApy: { headline: statedApy(f.product), d7: h.d7, d30: h.d30 },
      headlineWindow: f.product.houseApy
        ? 'realised 30-day change of the share price or NAV, annualised, after fees, no rewards'
        : f.product.apySource
          ? HEADLINE_WINDOW[f.product.apySource]
          : 'no net APY for this product yet',
      collateralApyMissing: statedApy(f.product) === null ? whyNoApy(f.product) : null,
      borrowApy: f.borrowApy,
      borrowKey: f.borrowKey,
      borrowAvg: f.borrowAvg,
      eMode: f.eMode,
      maxLtv: f.maxLtv,
      liquidationLtv: f.liquidationLtv,
      availableUsd: f.availableUsd,
      totalSuppliedUsd: f.totalSuppliedUsd,
      utilization: f.utilization,
      drawdown: h.drawdown,
      historyDays: h.days,
      asOf: f.asOf,
      usdAsOf: f.usdAsOf ?? f.asOf,
      source: f.source,
    };
  });

  return {
    rows,
    hidden,
    untracked: ctx.untracked,
    morphoAsOf: morpho?.snapshotAt ?? null,
    morphoPricesAt: morpho?.apiAt ?? null,
    morphoHistoryAt: morpho?.history?.at ?? null,
    tydroAsOf: aave?.snapshotAt ?? null,
    tydroBlock: aave?.market.blockNumber ?? null,
    eulerAsOf: universe.euler?.fetchedAt ?? null,
    onchainSources: [
      ...others.map((p) => ({
        name: p.name,
        asOf: new Date(p.market.blockTimestamp * 1000).toISOString(),
        block: p.market.blockNumber,
      })),
      ...[...new Set((compound?.markets ?? []).map((m) => m.chainId))].map((chainId) => {
        const ms = compound!.markets.filter((m) => m.chainId === chainId);
        const first = ms.reduce((a, b) => (b.blockTimestamp < a.blockTimestamp ? b : a));
        return {
          name: `Compound v3 on ${chainLabel(chainId)}`,
          asOf: new Date(first.blockTimestamp * 1000).toISOString(),
          block: first.blockNumber,
        };
      }),
      ...(curvance
        ? [
            {
              name: `Curvance on ${chainLabel(curvance.chainId)}`,
              asOf: new Date(curvance.blockTimestamp * 1000).toISOString(),
              block: curvance.blockNumber,
            },
          ]
        : []),
    ],
    now: universe.now,
  };
}
