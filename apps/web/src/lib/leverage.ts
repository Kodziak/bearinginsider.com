import 'server-only';
import { PRODUCTS } from '@bearing/registry';
import { eulerVaultSlug, trailingApy, worstDrawdown } from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { aaveEModePairs, getAave, getReserveHistory, type AaveReserveRow } from './aave';
import { denominationOfAsset, getUniverse, type Denomination, type VaultSummary } from './data';
import { CATEGORY_LABEL, pct } from './format';
import { statedApy } from './house-apy';
import { productLogo, tokenLogo } from './logos';
import { getMorpho, type MorphoMarket, type MorphoData } from './morpho';
import { memoized } from './request-memo';
import { getVaultDetail, type VaultDetail } from './vault';
import { oldest } from './as-of';
import { midasNoApy } from './vault-position';

export { MARKET_FLOOR_USD };

/** One market where a tracked product can be supplied as collateral against a borrowable asset. */
export interface LeverageRow {
  id: string;
  protocol: 'morpho' | 'tydro' | 'euler';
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
  /** Average borrow APY over stored history, where the venue has any. Null means spot only. */
  borrowAvg: BorrowAvg | null;
  /** Tydro e-mode category the LTV comes from, or null for the reserve's own LTV. */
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
  protocol: 'morpho' | 'tydro' | 'euler';
  chainId: number;
  symbol: string;
  address: string;
  loanSymbol: string;
  /** Size of the market (Morpho), the collateral reserve (Tydro) or the lending vault (Euler), USD. */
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
  /** Tydro: collateral or borrowing switched off, frozen or paused. Euler: LTV ramping down. */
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
  'kamino-api': '30-day tokens-per-share growth, annualised, from the Kamino API',
  'upshift-api': 'realised APY over the default window (7 or 30 days) from the Upshift API',
  'nest-api': 'realised 30d APY from the daily share price in the Nest API',
};

/** Product behind a token address: the registry, Avant on Ink, Morpho vault and Nest shares. */
function productIndex(vaults: VaultSummary[]) {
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
  for (const v of vaults) {
    if (v.earn) map.set(`${v.chains[0]}:${v.earn.address.toLowerCase()}`, v);
    if (v.morpho) map.set(`${v.morpho.chainId}:${v.morpho.address.toLowerCase()}`, v);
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

/** getVaultDetail does seven queries: run a few at a time so one request never opens a flood. */
async function detailsFor(slugs: string[]): Promise<Map<string, VaultDetail | null>> {
  const out = new Map<string, VaultDetail | null>();
  for (let i = 0; i < slugs.length; i += 4) {
    const batch = slugs.slice(i, i + 4);
    const got = await Promise.all(batch.map((s) => getVaultDetail(s).catch(() => null)));
    batch.forEach((s, j) => out.set(s, got[j] ?? null));
  }
  return out;
}

interface Candidate {
  id: string;
  protocol: 'morpho' | 'tydro' | 'euler';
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
async function reserveBorrowAvg(chainId: number, asset: string): Promise<BorrowAvg | null> {
  const pts = (await getReserveHistory(chainId, asset)).toSorted((a, b) => a.t - b.t);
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
// one more line in getLeverageData. Tydro e-mode is wired in tydroCandidates.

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

async function tydroCandidates(
  aave: NonNullable<Awaited<ReturnType<typeof getAave>>>,
  { productAt, hidden, untracked }: Ctx,
): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const asOf = aave.snapshotAt;
  const collaterals = aave.reserves.filter((r) => r.usageAsCollateralEnabled && r.ltv > 0);
  const loans = aave.reserves.filter((r) => r.borrowingEnabled);
  // E-mode: pairs of reserves that can only be borrowed against each other inside an e-mode
  // category, at the category's LTV. Used for collateral whose own LTV is 0; a reserve that also
  // has a base LTV keeps listing at the base LTV (its e-mode pairs are not added).
  const eModePairs = aaveEModePairs(aave).filter((p) => !(p.collateral.ltv > 0));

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
        return reserveBorrowAvg(l.chainId, l.asset).catch(() => null);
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
        protocol: 'tydro',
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
    if (!live(c) || !live(l)) {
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
      protocol: 'tydro',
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
      borrowAvg: avgs.get(`${l.chainId}:${l.asset.toLowerCase()}`) ?? null,
      availableUsd: Math.min(l.availableLiquidity, room) * l.priceUsd,
      totalSuppliedUsd: l.totalSuppliedUsd,
      utilization: l.utilization,
      asOf,
      source: 'Tydro PoolDataProvider, read on-chain',
    });
  };

  for (const c of collaterals) {
    for (const l of loans) {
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
        borrowAvg: null,
        availableUsd: Math.min(l.cashUsd, room),
        totalSuppliedUsd: l.tvlUsd,
        utilization: l.utilization,
        asOf,
        source: 'Euler Data API (vault rates and collateral LTVs)',
      });
    }
  }
  return out;
}

/**
 * Every market where a tracked product backs a borrow of a same-unit loan asset, with what we need
 * to compute net APY, buffer and max investment at any leverage on the client. Nothing is scored.
 */
/** Memoised 60 s per isolate: it reads the full vault detail of every collateral product. */
export function getLeverageData(): Promise<LeverageData> {
  return memoized('leverage', loadLeverageData);
}

async function loadLeverageData(): Promise<LeverageData> {
  const [universe, morpho, aave] = await Promise.all([getUniverse(), getMorpho(), getAave()]);
  const ctx: Ctx = {
    productAt: productIndex(universe.vaults),
    hidden: { floor: 0, borrowUnknown: 0, unit: 0, loanTracked: 0, disabled: 0, untracked: 0 },
    untracked: [],
  };
  const { hidden } = ctx;

  const found: Candidate[] = [
    ...(morpho ? morphoCandidates(morpho, ctx) : []),
    ...(aave ? await tydroCandidates(aave, ctx) : []),
    ...(universe.euler ? eulerCandidates(universe.euler, ctx) : []),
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
      protocolLabel:
        f.protocol === 'morpho' ? 'Morpho' : f.protocol === 'euler' ? 'Euler' : 'Tydro',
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
      collateralApyMissing: statedApy(f.product) === null ? midasNoApy(f.product) : null,
      borrowApy: f.borrowApy,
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
    now: universe.now,
  };
}
