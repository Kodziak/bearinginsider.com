import 'server-only';
import { aaveEModePairs, getAaveMarkets } from './aave';
import { oldest } from './as-of';
import { collateralOnlyNote, LOOP_LEVERAGE, type Family, type Route } from './asset-routes';
import { figures, fmtX, NO_LIQUIDITY_USD } from '@/components/leverage/figures';
import { getCompound } from './compound';
import { curvanceOffer, getCurvance } from './curvance';
import { denominationOfAsset, getUniverse, type VaultSummary } from './data';
import { apyMethodOf, EXIT_LABEL } from './filters';
import { TVL_FLOOR_USD } from './floor';
import { PROVIDER_NAME, usd } from './format';
import { NET_APY_METHOD_LABEL, NET_APY_METHOD_NOTE, statedApy } from './house-apy';
import { getLeverageData } from './leverage';
import { chainLogo, productLogo } from './logos';
import { tokenLogo } from './token-logo';
import { getMorpho } from './morpho';
import { apyRankable } from './rankable';
import { memoized } from './request-memo';
import { getTerms } from './terms';
import { wildcatOpenForDeposits, wildcatRoom } from '@bearing/core';

/** Picker family of a symbol: the unit rule the vault list uses for deposit assets. */
export const familyOf = (symbol: string): Family =>
  DOLLAR_TOKENS.has(symbol) ? 'USD' : /hype$/i.test(symbol) ? 'HYPE' : denominationOfAsset(symbol);

/** Dollar stablecoins whose symbol the unit rule does not read as one: USDT0, Plume's, Phantom's. */
const DOLLAR_TOKENS = new Set(['USD₮0', 'pUSD', 'CASH']);

/**
 * Where an asset can go, from data we already hold: no request of its own beyond what the vault,
 * market and leverage pages load.
 *
 *  - Vaults: products whose deposit asset our data states (Morpho, Lagoon, Atoma and Kamino
 *    `asset`, Accountable `assetSymbol`, Avant `assetSymbol`, Nest `depositAssets`, Ember
 *    `deposit` on each chain, Upshift
 *    `depositSymbol` on Solana, Stellar and Sui). Midas and Upshift EVM vaults state none, so they
 *    are counted, not matched by their unit.
 *  - Lending markets: Morpho markets by loan token, the reserves of every Aave v3 style pool we read
 *    (Tydro, Aave on Ethereum, SparkLend), Compound v3 markets by base asset, Curvance lend tokens, Euler lending vaults.
 *    A reserve that takes a token as collateral only (not lent, so it pays no rate) is listed with
 *    no APY and what can be borrowed against it. Collateral of Morpho and Compound markets is not.
 *  - Loops: leveraged-yield pairings whose loan token is the asset and whose collateral product
 *    takes that same asset as its deposit.
 */

export interface RoutesData {
  routes: Route[];
  /** Token mark per symbol, from the contract address of the largest route that has one. */
  assetLogos: Record<string, string>;
  /** USD price per symbol with its date and source, for setting an amount against sizes. */
  prices: Record<string, { usd: number; at: string | null; source: string }>;
  /** Products left out of the vault routes because our data states no deposit asset. */
  noDepositAsset: { count: number; providers: string[] };
  /** Vaults left out: closed or paused, or under the TVL floor. */
  hidden: { closed: number; floor: number; smallMarkets: number };
  now: number;
}

/** Solana's id in our chain list; its token marks are keyed by mint. */
const SOLANA = 501;

/**
 * Marks for tokens our sources name by symbol only, or on a chain without a listed contract: the
 * issuer's token as CoinGecko lists it (contracts checked 2026-12-15). XLM is Stellar's own coin.
 */
const NAMED_MARKS: Record<string, string | null> = {
  pUSD: tokenLogo(98866, '0xdddd73f5df1f0dc31373357beac77545dc5a6f3f'),
  FXRP: tokenLogo(14, '0xad552a648c74d49e10027ab8a618a3ad4901c5be'),
  // Nest's API names the holding: Hastra PRIME.
  PRIME: tokenLogo(1, '0x19ebb35279a16207ec4ba82799cc64715065f7f6'),
  XLM: chainLogo(148),
};

const SOURCE: Record<VaultSummary['dataSource'], string> = {
  'on-chain': 'On-chain reads (BearingInsider indexer)',
  'accountable-api': 'Accountable API',
  'morpho-api': 'Morpho vault reads',
  'lagoon-api': 'Lagoon API',
  'euler-api': 'Euler Data API',
  'kamino-api': 'Kamino API',
  'upshift-api': 'Upshift API',
  'nest-api': 'Nest API',
  'ember-api': 'Ember API',
  'wildcat-onchain': 'Wildcat market contracts',
};

/** Deposit assets our data states for a product, with the chain each is deposited on. */
export function depositAssetsOf(
  v: VaultSummary,
): { symbol: string; chainId: number; address?: string | null }[] {
  const at = (
    symbol: string | null | undefined,
    chainId: number | undefined,
    address?: string | null,
  ) => (symbol && chainId !== undefined ? [{ symbol, chainId, address }] : []);
  if (v.morpho) return at(v.morpho.asset.symbol, v.morpho.chainId, v.morpho.asset.address);
  if (v.lagoon) return at(v.lagoon.asset.symbol, v.lagoon.chainId, v.lagoon.asset.address);
  if (v.atoma) return at(v.atoma.asset.symbol, v.atoma.chainId, v.atoma.asset.address);
  if (v.kamino) return at(v.kamino.asset.symbol, v.chains[0], v.kamino.asset.mint);
  if (v.accountable) return at(v.accountable.assetSymbol, v.chains[0]);
  if (v.earn) return at(v.earn.assetSymbol, v.chains[0], v.earn.assetAddress);
  if (v.nest) return v.nest.depositAssets.flatMap((s) => at(s, v.chains[0]));
  if (v.ember)
    return v.ember.chains
      .filter((c) => c.status === 'active')
      .flatMap((c) => at(v.ember!.deposit.symbol, c.chainId, c.depositAddress));
  if (v.pareto) return at(v.pareto.asset.symbol, v.pareto.chainId, v.pareto.asset.address);
  if (v.wildcat) return at(v.wildcat.asset.symbol, v.wildcat.chainId, v.wildcat.asset.address);
  if (v.concrete) return at(v.concrete.asset.symbol, v.concrete.chainId, v.concrete.asset.address);
  // Blockhouse's tranches take USDC through its app: a Bedrock deposit, then a Royco request.
  if (v.royco) return at('USDC', v.royco.chainId, '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48');
  if (v.upshift) return at(v.upshift.depositSymbol, v.upshift.chainId);
  // Only tokens with a deposit asset: USYC is priced by an oracle in USD.
  if (v.onchain?.product.asset.address)
    return at(v.onchain.product.asset.symbol, v.onchain.chainId, v.onchain.product.asset.address);
  return [];
}

function apyOf(v: VaultSummary) {
  const m = apyMethodOf(v);
  const apy = statedApy(v);
  return {
    apy,
    apyLabel: apy === null || m === 'none' ? null : NET_APY_METHOD_LABEL[m],
    apyNote: apy === null || m === 'none' ? null : NET_APY_METHOD_NOTE[m],
  };
}

const unrankedOf = (v: VaultSummary): string | null =>
  apyRankable(v)
    ? null
    : v.belowHigh
      ? 'share price below its 90-day high'
      : 'left out of rankings, see the product page';

async function load(): Promise<RoutesData> {
  const [u, morpho, pools, compound, curvance, lev] = await Promise.all([
    getUniverse(),
    getMorpho().catch(() => null),
    getAaveMarkets(),
    getCompound(),
    getCurvance(),
    getLeverageData().catch(() => null),
  ]);
  const terms = await getTerms(u).catch(() => ({}) as Awaited<ReturnType<typeof getTerms>>);
  const routes: Route[] = [];
  const hidden = { closed: 0, floor: 0, smallMarkets: 0 };
  const noDeposit = new Map<string, number>();
  // Marks are looked up by contract address (symbols collide); the largest route's token wins.
  const marks = new Map<string, { src: string; size: number }>();
  const mark = (
    symbol: string,
    chainId: number,
    address: string | null | undefined,
    size: number | null,
  ) => {
    const src = tokenLogo(chainId === SOLANA ? 'solana' : chainId, address);
    if (src && (size ?? 0) >= (marks.get(symbol)?.size ?? -1))
      marks.set(symbol, { src, size: size ?? 0 });
  };
  const bySlug = new Map(u.vaults.map((v) => [v.slug, v]));
  const exitOf = (slug: string): Route['exit'] => {
    const t = terms[slug];
    return t && t.exit !== 'unknown' ? { label: EXIT_LABEL[t.exit], basis: t.exitBasis } : null;
  };

  for (const v of u.vaults) {
    const status = terms[v.slug]?.status;
    const deposits = depositAssetsOf(v);
    if (!v.euler && deposits.length === 0) {
      noDeposit.set(v.provider, (noDeposit.get(v.provider) ?? 0) + 1);
      continue;
    }
    // Concrete: offered only where the chain shows the vault takes deposits from anyone.
    if (
      status === 'closed' ||
      status === 'paused' ||
      (v.concrete && v.concrete.access.state !== 'open')
    ) {
      hidden.closed += 1;
      continue;
    }
    // Wildcat: a closed, delinquent or full market takes no deposits (wildcatOpenForDeposits).
    if (v.wildcat && !wildcatOpenForDeposits(v.wildcat)) {
      hidden.closed += 1;
      continue;
    }
    if (v.tvlUsd !== null && v.tvlUsd < TVL_FLOOR_USD) {
      hidden.floor += 1;
      continue;
    }
    const asOf = oldest(v.asOf, v.houseApy?.toT);
    const base = {
      name: v.name,
      href: `/vaults/${v.slug}`,
      logo: productLogo(v),
      ...apyOf(v),
      unranked: unrankedOf(v),
      exit: exitOf(v.slug),
      tvlUsd: v.tvlUsd,
      source: SOURCE[v.dataSource],
      asOf,
    };
    if (v.euler) {
      // An Euler lending vault is a market to supply to: listed there only.
      const e = v.euler;
      mark(e.asset.symbol, e.chainId, e.asset.address, v.tvlUsd);
      const price = e.tvlUsd && e.totalAssets ? e.tvlUsd / e.totalAssets : null;
      const room =
        e.supplyCap !== null && e.totalAssets !== null && price !== null
          ? Math.max(0, (e.supplyCap - e.totalAssets) * price)
          : null;
      routes.push({
        ...base,
        kind: 'supply',
        id: `euler:${v.slug}`,
        asset: e.asset.symbol,
        detail: ['Euler lending vault', e.entity?.name].filter(Boolean).join(' · '),
        chainId: e.chainId,
        roomUsd: room,
        roomLabel: room === null ? null : 'Room under the supply cap',
        asOf: oldest(e.fetchedAt),
      });
      continue;
    }
    for (const d of deposits) {
      mark(d.symbol, d.chainId, d.address, v.tvlUsd);
      // Ember vaults have a cap per chain, in the deposit coin; the coin's price is the vault's own.
      const on = v.ember?.chains.find((c) => c.chainId === d.chainId);
      // Wildcat: room under the market's cap, in the asset, at the market's own USD price.
      const wc = v.wildcat;
      const wildcatRoomUsd =
        wc && wc.supplyUsd !== null && wc.supply > 0
          ? wildcatRoom(wc) * (wc.supplyUsd / wc.supply)
          : null;
      const emberRoom =
        on && on.cap !== null && on.totalAssets && on.tvlUsd !== null
          ? Math.max(0, on.cap - on.totalAssets) * (on.tvlUsd / on.totalAssets)
          : null;
      routes.push({
        ...base,
        kind: 'vault',
        id: v.ember ? `vault:${v.slug}:${d.symbol}:${d.chainId}` : `vault:${v.slug}:${d.symbol}`,
        asset: d.symbol,
        detail: [
          PROVIDER_NAME[v.provider] ?? v.provider,
          v.curator,
          wc?.access.mode === 'credential' ? 'deposits need a credential' : null,
        ]
          .filter(Boolean)
          .join(' · '),
        chainId: d.chainId,
        roomUsd:
          v.atoma?.maxTotalAssets != null && v.tvlUsd !== null && v.atoma.totalAssets > 0
            ? Math.max(0, v.atoma.maxTotalAssets - v.atoma.totalAssets) *
              (v.tvlUsd / v.atoma.totalAssets)
            : v.accountable?.capacity != null && v.accountable.tvlAsset && v.tvlUsd !== null
              ? Math.max(0, v.accountable.capacity - v.accountable.tvlAsset) *
                (v.tvlUsd / v.accountable.tvlAsset)
              : (wildcatRoomUsd ?? emberRoom),
        roomLabel:
          v.atoma?.maxTotalAssets != null ||
          v.accountable?.capacity != null ||
          emberRoom !== null ||
          wildcatRoomUsd !== null
            ? 'Room under the deposit cap'
            : null,
      });
    }
  }

  for (const m of morpho?.markets ?? []) {
    if (m.small || m.supplyUsd === null) {
      hidden.smallMarkets += 1;
      continue;
    }
    if (!m.collateral.symbol || m.supplyApy === null) continue;
    mark(m.loan.symbol, m.chainId, m.loan.address, m.supplyUsd);
    routes.push({
      kind: 'supply',
      id: `morpho:${m.id}`,
      asset: m.loan.symbol,
      name: `${m.collateral.symbol} / ${m.loan.symbol}`,
      detail: `Morpho market, lent against ${m.collateral.symbol}, LLTV ${(m.lltv * 100).toFixed(1)}%`,
      href: `/markets/${m.id}`,
      logo: tokenLogo(m.chainId, m.loan.address),
      chainId: m.chainId,
      apy: m.supplyApy,
      apyLabel: NET_APY_METHOD_LABEL.spot,
      unranked: null,
      apyNote: 'Supply rate now, from the market’s interest rate model. Not a trailing average.',
      exit: {
        label: 'Up to market liquidity',
        basis:
          m.liquidityUsd === null
            ? null
            : `Supplied and not borrowed: ${Math.round(m.liquidityUsd).toLocaleString('en-US')} USD`,
      },
      tvlUsd: m.supplyUsd,
      roomUsd: null,
      roomLabel: null,
      source: 'Morpho Blue market state',
      asOf: oldest(morpho?.snapshotAt, m.usdAt),
    });
  }

  const blockTime = (seconds: number) => new Date(seconds * 1000).toISOString();
  for (const pool of pools) {
    const tydro = pool.platform === 'tydro';
    const pairs = aaveEModePairs(pool);
    for (const r of pool.reserves) {
      if (!r.isActive || r.isFrozen || r.isPaused) {
        hidden.closed += 1;
        continue;
      }
      if (r.small) {
        hidden.smallMarkets += 1;
        continue;
      }
      const collateralOnly = !r.borrowingEnabled && !(r.supplyApy > 0);
      const mine = collateralOnly ? pairs.filter((p) => p.collateral.asset === r.asset) : [];
      const best = mine.length ? Math.max(...mine.map((p) => p.ltv)) : null;
      mark(r.symbol, r.chainId, r.asset, r.totalSuppliedUsd);
      const room =
        r.supplyCap !== null && r.priceUsd !== null
          ? Math.max(0, (r.supplyCap - r.totalSupplied) * r.priceUsd)
          : null;
      routes.push({
        kind: 'supply',
        id: `reserve:${r.id}`,
        asset: r.symbol,
        name: `${r.symbol} on ${pool.name}`,
        detail: tydro
          ? `${pool.name} (Aave v3 on Ink) reserve`
          : `${pool.name} reserve${pool.platform === 'spark' ? ' (Aave v3 fork)' : ''}`,
        href: `/markets/aave/${r.id}`,
        logo: tokenLogo(r.chainId, r.asset),
        chainId: r.chainId,
        apy: collateralOnly ? null : r.supplyApy,
        apyLabel: collateralOnly ? null : NET_APY_METHOD_LABEL.spot,
        unranked: null,
        collateralOnly: collateralOnly
          ? collateralOnlyNote({
              ltv: r.ltv,
              eMode:
                best === null
                  ? null
                  : {
                      ltv: best,
                      debts: [
                        ...new Set(mine.filter((p) => p.ltv === best).map((p) => p.debt.symbol)),
                      ],
                    },
              incentivesApr: r.incentivesApr,
            })
          : null,
        apyNote: collateralOnly
          ? null
          : 'Variable supply rate now, without incentives. Not a trailing average.',
        exit:
          collateralOnly && !(r.totalBorrowedUsd > 0)
            ? { label: 'Any time', basis: 'Not lent out; locked only while it backs a loan' }
            : {
                label: 'Up to pool liquidity',
                basis: `Supplied and not borrowed: ${Math.round(r.liquidityUsd).toLocaleString('en-US')} USD`,
              },
        tvlUsd: r.totalSuppliedUsd,
        roomUsd: room,
        roomLabel: room === null ? null : 'Room under the supply cap',
        source: `${pool.name} reserve reads, on-chain`,
        asOf: blockTime(pool.market.blockTimestamp),
      });
    }
  }

  for (const m of compound?.markets ?? []) {
    if (m.paused?.supply) {
      hidden.closed += 1;
      continue;
    }
    if (m.small) {
      hidden.smallMarkets += 1;
      continue;
    }
    mark(m.base.symbol, m.chainId, m.base.address, m.totalSuppliedUsd);
    routes.push({
      kind: 'supply',
      id: `compound:${m.id}`,
      asset: m.base.symbol,
      name: `${m.label} on Compound v3`,
      detail: 'Compound v3 market, base asset',
      href: `/markets/compound/${m.id}`,
      logo: tokenLogo(m.chainId, m.base.address),
      chainId: m.chainId,
      apy: m.supplyApy,
      apyLabel: NET_APY_METHOD_LABEL.spot,
      unranked: null,
      apyNote:
        'Supply rate now, compounded per second, without COMP rewards. Not a trailing average.',
      exit: {
        label: 'Up to market liquidity',
        basis:
          m.liquidityUsd === null
            ? null
            : `Supplied and not borrowed: ${Math.round(m.liquidityUsd).toLocaleString('en-US')} USD`,
      },
      tvlUsd: m.totalSuppliedUsd,
      roomUsd: null,
      roomLabel: null,
      source: 'Compound v3 contract reads, on-chain',
      asOf: blockTime(m.blockTimestamp),
    });
  }

  // Curvance: lend tokens only. A paused, matured or deposit-paused token is not offered; a
  // collateral-only token earns nothing and has no row at all.
  for (const r of curvance?.rows ?? []) {
    if (r.state !== 'open') {
      hidden.closed += 1;
      continue;
    }
    if (r.small) {
      hidden.smallMarkets += 1;
      continue;
    }
    if (!curvanceOffer(r)) continue;
    const t = r.token;
    mark(t.asset.symbol, r.chainId, t.asset.address, r.suppliedUsd);
    routes.push({
      kind: 'supply',
      id: `curvance:${r.id}`,
      asset: t.asset.symbol,
      name: `${r.label} on Curvance`,
      detail: `Curvance isolated market, lend ${t.asset.symbol}`,
      href: `/markets/curvance/${r.id}`,
      logo: tokenLogo(r.chainId, t.asset.address),
      chainId: r.chainId,
      apy: t.supplyApy,
      apyLabel: NET_APY_METHOD_LABEL.spot,
      unranked: null,
      apyNote:
        'Supply rate now from the rate model, compounded every 10 minutes, without incentives. Not a trailing average.',
      exit: {
        label: 'Up to market liquidity',
        basis:
          r.liquidityUsd === null
            ? null
            : `Deposited and not borrowed: ${Math.round(r.liquidityUsd).toLocaleString('en-US')} USD`,
      },
      tvlUsd: r.suppliedUsd,
      roomUsd: null,
      roomLabel: null,
      source: 'Curvance contract reads, on-chain',
      asOf: blockTime(curvance!.blockTimestamp),
    });
  }

  for (const l of lev?.rows ?? []) {
    const product = bySlug.get(l.collateral.productSlug);
    if (!product) continue;
    // A loop starts from the loan token only where the collateral product takes that token.
    if (!depositAssetsOf(product).some((d) => d.symbol === l.loan.symbol)) continue;
    const f = figures(l, LOOP_LEVERAGE, 'headline', 'worst');
    routes.push({
      kind: 'loop',
      id: `loop:${l.id}`,
      asset: l.loan.symbol,
      name: `${l.collateral.productName} looped on ${l.protocolLabel}`,
      detail: `Deposit into ${l.collateral.productName}, supply its shares as collateral, borrow ${l.loan.symbol}`,
      href: l.href,
      logo: l.collateral.logo,
      chainId: l.chainId,
      apy: f.net,
      apyLabel: f.net === null ? null : `Net at ${fmtX(f.leverage)}`,
      apyNote: `On your own money at ${fmtX(f.leverage)} leverage, the leveraged-yield page’s default: leverage × collateral APY − (leverage − 1) × borrow APY. The borrow APY is the higher of the rate now and its stored average. Swap costs and rate changes are ignored.`,
      unranked:
        l.availableUsd < NO_LIQUIDITY_USD
          ? `under ${usd(NO_LIQUIDITY_USD)} left to borrow`
          : unrankedOf(product),
      collateralApy: f.collateralApyUsed,
      borrowApy: f.borrowUsed,
      maxLtv: l.maxLtv,
      exit: l.exit
        ? { label: l.exit, basis: 'Exit of the collateral product' }
        : exitOf(product.slug),
      tvlUsd: product.tvlUsd,
      roomUsd: l.availableUsd,
      roomLabel: `Borrowable ${l.loan.symbol} now`,
      source: `${l.source}; collateral APY from the product`,
      asOf: oldest(l.asOf, l.usdAsOf, product.asOf),
    });
  }

  // Prices: the Aave pools' oracles (Tydro first), loan tokens of Morpho markets, Morpho vault assets.
  const prices: RoutesData['prices'] = {};
  const put = (symbol: string, usd: number | null, at: string | null, source: string) => {
    if (usd === null || !(usd > 0) || prices[symbol]) return;
    prices[symbol] = { usd, at, source };
  };
  for (const p of pools)
    for (const r of p.reserves)
      put(r.symbol, r.priceUsd, blockTime(p.market.blockTimestamp), `Aave oracle (${p.name})`);
  for (const m of morpho?.markets ?? [])
    put(
      m.loan.symbol,
      m.loan.priceUsd,
      m.loan.priceAt ?? morpho?.snapshotAt ?? null,
      m.loan.priceSource ?? 'Morpho',
    );
  for (const v of u.vaults)
    if (v.morpho)
      put(
        v.morpho.asset.symbol,
        v.morpho.asset.priceUsd,
        v.morpho.asset.priceAt ?? u.morphoFetchedAt,
        v.morpho.asset.priceSource ?? 'Morpho',
      );

  return {
    routes,
    assetLogos: {
      ...Object.fromEntries(
        Object.entries(NAMED_MARKS).flatMap(([s, src]) => (src ? [[s, src]] : [])),
      ),
      ...Object.fromEntries([...marks].map(([symbol, m]) => [symbol, m.src])),
    },
    prices,
    noDepositAsset: {
      count: [...noDeposit.values()].reduce((s, n) => s + n, 0),
      providers: [...noDeposit.keys()].map((p) => PROVIDER_NAME[p] ?? p),
    },
    hidden,
    now: u.now,
  };
}

export function getRoutes(): Promise<RoutesData> {
  // Shared between isolates like the universe: rebuilt from four loaders, a cold isolate took 4 to 6 s.
  return memoized('asset-routes', load, 2 * 60_000, 30 * 60_000, { shared: true });
}
