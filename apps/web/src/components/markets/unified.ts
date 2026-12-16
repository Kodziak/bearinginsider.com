import { productLogo } from '@/lib/logos';
import { tokenLogo } from '@/lib/token-logo';
import type { AaveReserveRow } from '@/lib/aave';
import type { CometRow } from '@/lib/compound';
import { chainLabel, pct, usd } from '@/lib/format';
import type { EulerMarketRow } from '@/lib/markets';
import type { MorphoMarket } from '@/lib/morpho';
import { bestEModeLtv, eModeLtvText, flagsOf, fmtMoney, reserveNotes } from './format';
import type { Platform } from './platform';

/** A token's symbol and logo, looked up here so the browser needs no list of logos. */
interface Mark {
  symbol: string;
  logo: string | null;
}

/**
 * One lending market from any source (Morpho, the Aave v3 style pools, Euler, Compound v3), on
 * common facts. Every rate, utilization and
 * LTV here is a fraction (0.05 = 5%), the unit all three sources already use. Money is USD.
 * A fact a source does not have is null and shows as a dash, never 0.
 */
export interface UnifiedMarket {
  /** Unique across platforms. */
  key: string;
  platform: Platform;
  /** Our page for it: /markets/[id], /markets/aave/[id], /markets/compound/[id] or the Euler vault page. */
  href: string;
  chainId: number;
  /** Market name: "mM1-USD / USDC", "USDC", "Euler Prime USDC". */
  label: string;
  /** Muted second line: tracked product names, collateral list. */
  sub: string | null;
  mark: { kind: 'pair'; main: Mark; second: Mark } | ({ kind: 'token' } & Mark);
  suppliedUsd: number | null;
  /** Shown when there is no USD price: the token amount. */
  suppliedText: string;
  suppliedTitle: string;
  borrowedUsd: number | null;
  supplyApy: number | null;
  borrowApy: number | null;
  /** Small line under the supply or borrow APY (Merkl APR, points). */
  supplyNote: string | null;
  borrowNote: string | null;
  utilization: number | null;
  /** Utilization bar tick: the target or optimal utilization where the source states one. */
  utilizationTick: number | null;
  liquidityUsd: number | null;
  liquidityText: string;
  /** The one LTV fact each venue states, labelled: "LLTV" 86%, "Max LTV" 75%, "Max borrow LTV" 85%. */
  limit: { label: string; value: string; note: string | null };
  /** Plain-words definition of that fact, for the tooltip. */
  limitTitle: string;
  /** What the limit column sorts by. */
  riskValue: number | null;
  /** Morpho only: the market's oracle contract, linked to our address page. */
  oracle: string | null;
  /** State flags that are plain facts (Frozen, Paused...). */
  flags: string[];
  /** One plain sentence on borrowing state, e.g. "New borrows disabled; $359M still borrowed". */
  stateNote: string | null;
  /** The same state in two or three words for the table row, with a tone for its dot. */
  status: { tone: 'off' | 'limited'; label: string } | null;
  /** Under the floor: rates are not shown. */
  small: boolean;
  /** Nothing supplied at all (Morpho only). */
  empty: boolean;
  /** Symbols the filters match on. */
  symbols: string[];
  /** The asset lenders supply and borrowers take. */
  loanSymbol: string;
  /** Source and as-of for tooltips. */
  source: string;
}

/**
 * Supplied and borrowed sums of the listed rows, and how many rows have no USD price (left out of
 * the sum, never counted as 0). Chains are the ones with a row, most supplied first.
 */
export function marketTotals(
  rows: readonly Pick<UnifiedMarket, 'chainId' | 'suppliedUsd' | 'borrowedUsd'>[],
) {
  let supplied = 0;
  let borrowed = 0;
  let unpricedSupply = 0;
  let unpricedBorrow = 0;
  const byChain = new Map<number, number>();
  for (const m of rows) {
    if (m.suppliedUsd === null) unpricedSupply++;
    else supplied += m.suppliedUsd;
    if (m.borrowedUsd === null) unpricedBorrow++;
    else borrowed += m.borrowedUsd;
    byChain.set(m.chainId, (byChain.get(m.chainId) ?? 0) + (m.suppliedUsd ?? 0));
  }
  const chainIds = [...byChain.entries()].toSorted((a, b) => b[1] - a[1]).map(([id]) => id);
  return { supplied, borrowed, unpricedSupply, unpricedBorrow, chainIds };
}

const stamp = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

export function fromMorpho(
  m: MorphoMarket,
  snapshotAt: string,
  apiAt: string | null = null,
): UnifiedMarket {
  const avail = Math.max(0, m.supplyAssets - m.borrowAssets);
  const prods = [
    m.collateral.product ? m.collateral.product.name : 'Collateral not tracked',
    m.loan.product ? `loan: ${m.loan.product.name}` : null,
  ].filter(Boolean);
  return {
    key: `morpho-${m.id}`,
    platform: 'morpho',
    href: `/markets/${m.id}`,
    chainId: m.chainId,
    label: `${m.collateral.symbol} / ${m.loan.symbol}`,
    sub: prods.join(' · '),
    mark: {
      kind: 'pair',
      main: {
        symbol: m.collateral.symbol,
        logo:
          (m.collateral.product ? productLogo(m.collateral.product) : null) ??
          tokenLogo(m.chainId, m.collateral.address),
      },
      second: { symbol: m.loan.symbol, logo: tokenLogo(m.chainId, m.loan.address) },
    },
    suppliedUsd: m.supplyUsd,
    suppliedText: fmtMoney(m.supplyUsd, m.supplyAssets, m.loan.symbol),
    suppliedTitle: `${m.supplyAssets.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${m.loan.symbol}${m.supplyUsd === null ? `. No USD price for ${m.loan.symbol}.` : ''}`,
    borrowedUsd: m.borrowUsd,
    supplyApy: m.small ? null : m.supplyApy,
    borrowApy: m.small ? null : m.borrowApy,
    supplyNote: null,
    borrowNote: null,
    utilization: m.utilization,
    utilizationTick: 0.9,
    liquidityUsd: m.liquidityUsd,
    liquidityText: fmtMoney(m.liquidityUsd, avail, m.loan.symbol),
    limit: { label: 'LLTV', value: pct(m.lltv, 1), note: null },
    limitTitle: `LLTV ${pct(m.lltv, 1)}: the most a borrower can borrow against the collateral, and the level at which liquidation starts. Fixed when the market was created.`,
    riskValue: m.lltv,
    oracle: m.oracle,
    flags: [],
    stateNote: null,
    status: null,
    small: m.small,
    empty: m.supplyAssets === 0,
    symbols: [m.collateral.symbol, m.loan.symbol],
    loanSymbol: m.loan.symbol,
    source: apiAt
      ? `Source: Morpho Blue contracts, read on-chain. As of ${stamp(snapshotAt)}. USD prices from Morpho market data as of ${stamp(apiAt)}.`
      : `Source: Morpho API, current market state. As of ${stamp(snapshotAt)}.`,
  };
}

/** A reserve's borrowing state in two or three words. Shared by the markets table and the reserve page. */
export function tydroStatus(r: AaveReserveRow, flags: string[]): UnifiedMarket['status'] {
  const hard = flags.find((f) => f === 'Frozen' || f === 'Paused' || f === 'Inactive');
  if (hard) return { tone: 'off', label: hard };
  if (r.borrowingEnabled) return null;
  return r.eModes?.some((e) => e.borrowable)
    ? { tone: 'limited', label: 'Borrow in e-mode only' }
    : { tone: 'off', label: 'Borrowing off' };
}

/**
 * Second line of a reserve row: the borrowing state, or what is borrowed when borrowing is open.
 * Where a venue runs several pools it starts with the pool's name, since one asset sits in several of them.
 */
function reserveSub(r: AaveReserveRow, flags: string[]): string {
  const st = tydroStatus(r, flags);
  const state = st ? st.label : `${usd(r.totalBorrowedUsd)} borrowed`;
  const pool = r.marketName.replace(/^(Aave|Tydro) ?(v3 )?/, '');
  return pool && r.platform !== 'spark' ? `${pool} · ${state}` : state;
}

/** Where an Aave style reserve was read, for the source line. */
const reserveVenue = (r: AaveReserveRow) =>
  r.platform === 'tydro' ? r.marketName : `the ${r.marketName} pool on ${chainLabel(r.chainId)}`;

/** A reserve of any Aave v3 style pool: Tydro, the Aave v3 pools, SparkLend. */
export function fromAaveReserve(r: AaveReserveRow, blockAt: string): UnifiedMarket {
  const em = bestEModeLtv(r);
  const notes = reserveNotes(r);
  const flags = flagsOf(r)
    .filter((f) => !f.startsWith('LTV 0%'))
    // The plain sentence in stateNote says it, with the amount still borrowed.
    .filter((f) => f !== 'Borrowing disabled');
  const status = tydroStatus(r, flags);
  // Closed to new borrows: the rate is only what loans already open pay, not one anyone can take.
  const closed = status?.tone === 'off';
  return {
    key: r.platform === 'tydro' ? `tydro-${r.id}` : `${r.platform}-${r.id}`,
    platform: r.platform,
    href: `/markets/aave/${r.id}`,
    chainId: r.chainId,
    label: r.symbol,
    sub: reserveSub(r, flags),
    mark: { kind: 'token', symbol: r.symbol, logo: tokenLogo(r.chainId, r.asset) },
    suppliedUsd: r.totalSuppliedUsd,
    suppliedText: usd(r.totalSuppliedUsd),
    suppliedTitle: `${r.totalSupplied.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${r.symbol}`,
    borrowedUsd: r.totalBorrowedUsd,
    supplyApy: r.small ? null : r.supplyApy,
    borrowApy: r.small ? null : r.borrowApy,
    supplyNote:
      [
        r.incentivesApr ? `+${pct(r.incentivesApr, 1)} Merkl` : null,
        r.supplyPoints?.length ? '+ points' : null,
      ]
        .filter(Boolean)
        .join(', ') || null,
    borrowNote:
      [closed ? 'open loans only' : null, r.borrowPoints?.length ? '+ points' : null]
        .filter(Boolean)
        .join(', ') || null,
    utilization: r.totalSuppliedUsd > 0 ? r.utilization : null,
    utilizationTick: r.irm?.optimalUsageRatio ?? null,
    liquidityUsd: r.liquidityUsd,
    liquidityText: usd(r.liquidityUsd),
    limit: {
      label: 'Max LTV',
      value: pct(r.ltv, 0),
      note: em ? `${pct(em.ltv, 0)} in e-mode` : null,
    },
    limitTitle: notes.collateral
      ? `${notes.collateral}.${em ? ` ${eModeLtvText(em)}.` : ''}`
      : `Max LTV ${pct(r.ltv, 0)}: the most a borrower can borrow against this asset. Liquidation threshold ${pct(r.liquidationThreshold, 0)}.${em ? ` ${eModeLtvText(em)}.` : ''}`,
    riskValue: Math.max(r.ltv, em?.ltv ?? 0),
    oracle: null,
    flags,
    stateNote: notes.newBorrows,
    status,
    small: r.small,
    empty: false,
    symbols: [r.symbol],
    loanSymbol: r.symbol,
    source: `Source: read on-chain from ${reserveVenue(r)}. As of ${stamp(blockAt)}.`,
  };
}

/** The Tydro row, as before the other pools were read. */
export const fromTydro = fromAaveReserve;

/** Comet state in two or three words: supply paused, or no collateral open to new borrows. */
export function cometStatus(m: CometRow): UnifiedMarket['status'] {
  if (m.paused?.supply) return { tone: 'off', label: 'Supply paused' };
  if (m.paused?.withdraw) return { tone: 'off', label: 'Withdrawals paused' };
  if (m.openCollateral.length === 0) return { tone: 'off', label: 'No open collateral' };
  return null;
}

/**
 * A Compound v3 market: the base asset is what is supplied and borrowed. Collateral is listed on
 * the second line; it earns nothing and is not counted in supplied.
 */
export function fromComet(m: CometRow): UnifiedMarket {
  const blockAt = new Date(m.blockTimestamp * 1000).toISOString();
  const cols = m.openCollateral.map((c) => c.symbol);
  const best = m.openCollateral.reduce(
    (a, c) => (c.borrowCollateralFactor > a ? c.borrowCollateralFactor : a),
    0,
  );
  const status = cometStatus(m);
  const sym = m.base.symbol;
  return {
    key: `compound-${m.id}`,
    platform: 'compound',
    href: `/markets/compound/${m.id}`,
    chainId: m.chainId,
    label: m.label,
    sub: cols.length
      ? `Collateral: ${cols.slice(0, 3).join(', ')}${cols.length > 3 ? ` +${cols.length - 3}` : ''}`
      : (status?.label ?? null),
    mark: { kind: 'token', symbol: sym, logo: tokenLogo(m.chainId, m.base.address) },
    suppliedUsd: m.totalSuppliedUsd,
    suppliedText: fmtMoney(m.totalSuppliedUsd, m.totalSupplied, sym),
    suppliedTitle: `${m.totalSupplied.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${sym} lent. Collateral posted is not counted: it is not lent.`,
    borrowedUsd: m.totalBorrowedUsd,
    supplyApy: m.small ? null : m.supplyApy,
    borrowApy: m.small ? null : m.borrowApy,
    supplyNote: null,
    borrowNote: null,
    utilization: m.totalSupplied > 0 ? m.utilization : null,
    utilizationTick: m.irm?.borrowKink ?? null,
    liquidityUsd: m.liquidityUsd,
    liquidityText: fmtMoney(m.liquidityUsd, m.availableLiquidity, sym),
    limit: { label: 'Borrow factor', value: best > 0 ? pct(best, 0) : '—', note: null },
    limitTitle: `Highest borrow collateral factor among the ${cols.length} collateral assets open to new borrows (${cols.join(', ') || 'none'}): the most a borrower can borrow against it. Each collateral has its own, and a higher liquidation factor.`,
    riskValue: best || null,
    oracle: null,
    flags: [],
    stateNote: null,
    status,
    small: m.small,
    empty: m.totalSupplied === 0,
    symbols: [sym, ...cols],
    loanSymbol: sym,
    source: `Source: read on-chain from the Comet contract. As of ${stamp(blockAt)}.`,
  };
}

export function fromEuler(r: EulerMarketRow, snapshotAt: string): UnifiedMarket {
  const cols = r.collateralSymbols;
  return {
    key: `euler-${r.slug}`,
    platform: 'euler',
    href: `/vaults/${r.slug}`,
    chainId: r.chainId,
    label: r.name,
    sub: cols.length
      ? `Collateral: ${cols.slice(0, 3).join(', ')}${cols.length > 3 ? ` +${cols.length - 3}` : ''}`
      : null,
    mark: { kind: 'token', symbol: r.assetSymbol, logo: tokenLogo(r.chainId, r.assetAddress) },
    suppliedUsd: r.suppliedUsd,
    suppliedText: r.suppliedUsd === null ? '—' : usd(r.suppliedUsd),
    suppliedTitle: `Total supplied in ${r.assetSymbol}, at its USD price`,
    borrowedUsd: r.borrowedUsd,
    supplyApy: r.small ? null : r.supplyApy,
    borrowApy: r.small ? null : r.borrowApy,
    supplyNote: null,
    borrowNote: null,
    utilization: r.utilization,
    utilizationTick: null,
    liquidityUsd: r.liquidityUsd,
    liquidityText: r.liquidityUsd === null ? '—' : usd(r.liquidityUsd),
    limit: { label: 'Max borrow LTV', value: pct(r.maxBorrowLtv, 0), note: null },
    limitTitle: `Highest borrow LTV the vault's governor set for an accepted collateral (${cols.join(', ') || 'none'}). Each collateral has its own.`,
    riskValue: r.maxBorrowLtv,
    oracle: null,
    flags: [],
    stateNote: null,
    status: null,
    small: r.small,
    empty: false,
    symbols: [r.assetSymbol, ...cols],
    loanSymbol: r.assetSymbol,
    source: `Source: Euler data, the vault's rate model. As of ${stamp(snapshotAt)}.`,
  };
}
