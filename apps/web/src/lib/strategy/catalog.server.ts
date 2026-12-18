import 'server-only';
import { figures } from '@/components/leverage/figures';
import { aaveEModePairs, getAaveMarkets, type AaveReserveRow } from '../aave';
import { oldest } from '../as-of';
import { LOOP_LEVERAGE } from '../asset-routes';
import { getCompound } from '../compound';
import { getCurvance } from '../curvance';
import { getUniverse } from '../data';
import { accessLabel } from '../filters';
import { NET_APY_METHOD_LABEL, statedApy } from '../house-apy';
import { getLeverageData, productIndex } from '../leverage';
import { getMorpho } from '../morpho';
import { eulerVaultSlug } from '@bearing/core';
import { memoized } from '../request-memo';
import { apyMethodOf } from '../filters';
import { depositAssetsOf, familyOf, getRoutes } from '../routes';
import { getTerms } from '../terms';
import { tokenLogo } from '../token-logo';
import type { CatalogWire, Loop, Pair, Place, Pool, Token } from './model';

/**
 * Everything a strategy can use, from data other pages already load: the places of /routes, every
 * collateral and loan pair of the markets we read, the loops of /leveraged-yield, and prices.
 * Served by /list-data/strategies.
 */
const SOLANA = 501;
const lc = (a: string | null | undefined) => a?.toLowerCase() ?? null;
const blockTime = (s: number) => new Date(s * 1000).toISOString();

interface Seen {
  symbol: string;
  chain: number;
  address: string | null;
  usd: number | null;
  at: string | null;
  source: string | null;
  /** USD in the place it was seen in; the largest decides which token owns a symbol. */
  size: number;
}

async function load(): Promise<CatalogWire> {
  const [u, routes, morpho, pools, compound, curvance, lev] = await Promise.all([
    getUniverse(),
    getRoutes(),
    getMorpho().catch(() => null),
    getAaveMarkets(),
    getCompound(),
    getCurvance(),
    getLeverageData().catch(() => null),
  ]);
  const terms = await getTerms(u).catch(() => ({}) as Awaited<ReturnType<typeof getTerms>>);
  const productAt = productIndex(u.vaults);
  const bySlug = new Map(u.vaults.map((v) => [v.slug, v]));

  // --- tokens: one per chain and contract, keyed by symbol ------------------------------------
  const seen: Seen[] = [];
  const see = (
    symbol: string,
    chain: number,
    address: string | null | undefined,
    usd: number | null,
    at: string | null,
    source: string | null,
    size: number | null,
  ) => {
    if (symbol)
      seen.push({
        symbol,
        chain,
        address: lc(address),
        usd: usd && usd > 0 ? usd : null,
        at,
        source,
        size: size ?? 0,
      });
  };
  for (const p of pools)
    for (const r of p.reserves)
      see(
        r.symbol,
        r.chainId,
        r.asset,
        r.priceUsd,
        blockTime(p.market.blockTimestamp),
        `Aave oracle (${p.name})`,
        r.totalSuppliedUsd,
      );
  for (const m of morpho?.markets ?? [])
    for (const t of [m.loan, m.collateral])
      see(
        t.symbol,
        m.chainId,
        t.address,
        t.priceUsd,
        t.priceAt ?? morpho?.snapshotAt ?? null,
        t.priceSource ?? 'Morpho',
        t === m.loan ? m.supplyUsd : m.borrowUsd,
      );
  for (const m of compound?.markets ?? []) {
    const at = blockTime(m.blockTimestamp);
    see(
      m.base.symbol,
      m.chainId,
      m.base.address,
      m.base.priceUsd,
      at,
      'Compound v3 price feed',
      m.totalSuppliedUsd,
    );
    for (const c of m.collaterals)
      see(
        c.symbol,
        m.chainId,
        c.asset,
        c.priceUsd,
        at,
        'Compound v3 price feed',
        c.totalSuppliedUsd,
      );
  }
  // Curvance: the oracle price of each token's asset, at the block the markets were read.
  for (const r of curvance?.rows ?? []) {
    const at = blockTime(curvance!.blockTimestamp);
    see(
      r.token.asset.symbol,
      r.chainId,
      r.token.asset.address,
      r.token.asset.priceUsd,
      at,
      'Curvance OracleManager',
      r.suppliedUsd,
    );
    see(
      r.collateral.asset.symbol,
      r.chainId,
      r.collateral.asset.address,
      r.collateral.asset.priceUsd,
      at,
      'Curvance OracleManager',
      r.collateral.totalAssetsUsd,
    );
  }
  const eulerVaults = u.euler?.snapshot.vaults ?? [];
  for (const v of eulerVaults) {
    const price = v.tvlUsd && v.totalAssets ? v.tvlUsd / v.totalAssets : null;
    see(
      v.asset.symbol,
      v.chainId,
      v.asset.address,
      price,
      u.euler!.fetchedAt,
      'Euler vault contract, read on-chain',
      v.tvlUsd,
    );
    for (const c of v.collaterals)
      if (c.symbol) see(c.symbol, v.chainId, c.asset, null, null, null, 0);
  }
  for (const v of u.vaults)
    for (const d of depositAssetsOf(v)) {
      const m = v.morpho;
      see(
        d.symbol,
        d.chainId,
        // Ember names the contract a deposit goes to, not the coin.
        v.ember ? null : d.address,
        m ? m.asset.priceUsd : null,
        m ? (m.asset.priceAt ?? u.morphoFetchedAt) : null,
        m ? (m.asset.priceSource ?? 'Morpho') : null,
        v.tvlUsd,
      );
    }

  // The contract with the most money behind it owns "chain:symbol"; another one with the same
  // symbol on that chain is a different token and carries its address in the key and the name.
  const owner = new Map<string, { address: string; size: number }>();
  const sizes = new Map<string, number>();
  for (const s of seen) {
    if (!s.address) continue;
    const k = `${s.chain}:${s.symbol}|${s.address}`;
    sizes.set(k, (sizes.get(k) ?? 0) + s.size);
  }
  for (const [k, size] of sizes) {
    const cut = k.lastIndexOf('|');
    const name = k.slice(0, cut);
    const had = owner.get(name);
    if (!had || size > had.size) owner.set(name, { address: k.slice(cut + 1), size });
  }
  const keyOf = (symbol: string, chain: number, address?: string | null) => {
    const base = `${chain}:${symbol}`;
    const a = lc(address);
    const own = owner.get(base);
    return a && own && own.address !== a ? `${base}:${a}` : base;
  };
  const tokens = new Map<string, Token>();
  const priceRank = new Map<string, number>();
  for (const s of seen) {
    const key = keyOf(s.symbol, s.chain, s.address);
    const own = key.split(':').length === 2;
    let t = tokens.get(key);
    if (!t) {
      const product = s.address ? productAt(s.chain, s.address) : null;
      const address = s.address ?? owner.get(key)?.address ?? null;
      const method = product ? apyMethodOf(product) : 'none';
      const apy = product ? statedApy(product) : null;
      t = {
        key,
        symbol: own ? s.symbol : `${s.symbol} (${s.address!.slice(0, 6)}…${s.address!.slice(-4)})`,
        chain: s.chain,
        family: familyOf(s.symbol),
        logo:
          tokenLogo(s.chain === SOLANA ? 'solana' : s.chain, address) ??
          (own ? (routes.assetLogos[s.symbol] ?? null) : null),
        usd: null,
        priceAt: null,
        priceSource: null,
        ...(product
          ? {
              product: {
                slug: product.slug,
                name: product.name,
                apy,
                apyLabel: apy === null || method === 'none' ? null : NET_APY_METHOD_LABEL[method],
                asOf: oldest(product.asOf, product.houseApy?.toT),
                source: 'its product page',
              },
            }
          : {}),
      };
      tokens.set(key, t);
    }
    // The price from the place with the most money in it.
    if (s.usd !== null && s.size >= (priceRank.get(key) ?? -1)) {
      t.usd = s.usd;
      t.priceAt = s.at;
      t.priceSource = s.source;
      priceRank.set(key, s.size);
    }
  }
  // The same symbol on a chain where no source prices it: the price we hold for the symbol.
  for (const t of tokens.values()) {
    const p =
      t.usd === null && !t.product && t.key === `${t.chain}:${t.symbol}`
        ? routes.prices[t.symbol]
        : undefined;
    if (p) Object.assign(t, { usd: p.usd, priceAt: p.at, priceSource: p.source });
  }

  // --- places: the routes that are not loops --------------------------------------------------
  const reserves = new Map(pools.flatMap((p) => p.reserves.map((r) => [r.id, r] as const)));
  const morphoById = new Map((morpho?.markets ?? []).map((m) => [m.id, m]));
  const cometById = new Map((compound?.markets ?? []).map((m) => [m.id, m]));
  const curvanceById = new Map((curvance?.rows ?? []).map((r) => [r.id, r]));
  const places: Place[] = [];
  for (const r of routes.routes) {
    if (r.kind === 'loop') continue;
    const [kind = '', ...rest] = r.id.split(':');
    const id = rest.join(':');
    let address: string | null | undefined = null;
    let slug: string | null = null;
    let rewardsApr: number | null = null;
    if (kind === 'reserve') {
      address = reserves.get(id)?.asset;
      rewardsApr = reserves.get(id)?.incentivesApr ?? null;
    } else if (kind === 'morpho') address = morphoById.get(id)?.loan.address;
    else if (kind === 'compound') address = cometById.get(id)?.base.address;
    else if (kind === 'curvance') address = curvanceById.get(id)?.token.asset.address;
    else if (kind === 'euler') {
      const v = bySlug.get(id);
      address = v?.euler?.asset.address;
      slug = id;
      const tokenRewards = v?.euler?.rewards.filter((x) => x.form === 'token' && x.apr) ?? [];
      rewardsApr = tokenRewards.length ? tokenRewards.reduce((n, x) => n + x.apr!, 0) : null;
    } else {
      slug = rest[0] ?? null;
      const v = slug ? bySlug.get(slug) : undefined;
      address = v?.ember
        ? null
        : v &&
          depositAssetsOf(v).find((d) => d.symbol === r.asset && d.chainId === r.chainId)?.address;
    }
    const access = slug ? terms[slug]?.access : undefined;
    const key = keyOf(r.asset, r.chainId, address);
    if (!tokens.has(key)) continue;
    places.push({
      id: r.id,
      kind: r.kind,
      token: key,
      name: r.name,
      detail: r.detail,
      href: r.href,
      logo: r.logo,
      apy: r.apy ?? (r.collateralOnly ? 0 : null),
      apyLabel: r.apyLabel,
      apyNote: r.apyNote ?? r.collateralOnly ?? null,
      unranked: r.unranked ?? (r.collateralOnly ? 'pays no supply rate' : null),
      rewardsApr: rewardsApr && rewardsApr > 0 ? rewardsApr : null,
      exit: r.exit,
      access:
        access && access !== 'unknown' && access !== 'permissionless' ? accessLabel(access) : null,
      tvlUsd: r.tvlUsd,
      roomUsd: r.roomUsd,
      roomLabel: r.roomLabel,
      slug,
      source: r.source,
      asOf: r.asOf,
    });
  }
  const placeIds = new Set(places.map((p) => p.id));

  // --- borrowing: every collateral and loan pair of the markets we read -----------------------
  const live = (r: AaveReserveRow) => r.isActive && !r.isFrozen && !r.isPaused && !r.small;
  const outPools = pools.map((p): Pool => {
    const eModes = aaveEModePairs(p);
    const inEMode = new Set(eModes.map((e) => e.collateral.asset));
    const cs = p.reserves.filter(
      (r) => live(r) && ((r.usageAsCollateralEnabled && r.ltv >= 0.01) || inEMode.has(r.asset)),
    );
    const ds = p.reserves.filter(
      (r) => live(r) && r.borrowingEnabled && Number.isFinite(r.borrowApy),
    );
    const ci = new Map(cs.map((r, i) => [r.asset, i]));
    const di = new Map(ds.map((r, i) => [r.asset, i]));
    const cats = new Map<
      number,
      { label: string; ltv: number; liq: number; c: Set<number>; d: Set<number> }
    >();
    for (const e of eModes) {
      const c = ci.get(e.collateral.asset);
      const d = di.get(e.debt.asset);
      if (c === undefined || d === undefined) continue;
      const cat = cats.get(e.categoryId) ?? {
        label: e.label,
        ltv: e.ltv,
        liq: e.liquidationThreshold,
        c: new Set(),
        d: new Set(),
      };
      cat.c.add(c);
      cat.d.add(d);
      cats.set(e.categoryId, cat);
    }
    return {
      key: p.key,
      name: p.name,
      source: `${p.name} reserve reads, on-chain`,
      asOf: blockTime(p.market.blockTimestamp),
      collateral: cs.map((r) => [
        keyOf(r.symbol, r.chainId, r.asset),
        r.asset.toLowerCase(),
        `reserve:${r.id}`,
        `/markets/aave/${r.id}`,
        r.usageAsCollateralEnabled ? r.ltv : 0,
        r.liquidationThreshold,
        r.supplyApy,
        r.debtCeilingUsd != null && r.debtCeilingUsd > 0 ? 1 : 0,
      ]),
      debt: ds.map((r) => {
        const room = r.borrowCap === null ? Infinity : Math.max(0, r.borrowCap - r.totalBorrowed);
        return [
          keyOf(r.symbol, r.chainId, r.asset),
          r.asset.toLowerCase(),
          r.borrowApy,
          Math.round(Math.min(r.availableLiquidity, room) * r.priceUsd),
          r.borrowableInIsolation === true ? 1 : 0,
        ];
      }),
      eModes: [...cats.values()].map((c) => [c.label, c.ltv, c.liq, [...c.c], [...c.d]]),
    };
  });

  const pairs: Pair[] = [];
  for (const m of morpho?.markets ?? []) {
    if (
      m.small ||
      !(m.lltv > 0) ||
      m.borrowApy === null ||
      m.liquidityUsd === null ||
      !m.collateral.symbol
    )
      continue;
    pairs.push({
      id: `morpho:${m.id}`,
      venue: 'Morpho',
      href: `/markets/${m.id}`,
      collateral: keyOf(m.collateral.symbol, m.chainId, m.collateral.address),
      reserve: null,
      loan: keyOf(m.loan.symbol, m.chainId, m.loan.address),
      maxLtv: m.lltv,
      liqLtv: m.lltv,
      eMode: null,
      borrowKey: `b:morpho:${m.id}`,
      supplyKey: null,
      borrowApy: m.borrowApy,
      supplyApy: 0,
      availableUsd: Math.round(m.liquidityUsd),
      source: 'Morpho Blue market state',
      asOf: oldest(morpho?.snapshotAt, m.usdAt),
    });
  }
  for (const m of compound?.markets ?? []) {
    if (m.small || m.paused?.supply || m.paused?.withdraw || m.liquidityUsd === null) continue;
    for (const c of m.openCollateral)
      pairs.push({
        id: `compound:${m.id}:${c.asset.toLowerCase()}`,
        venue: 'Compound v3',
        href: `/markets/compound/${m.id}`,
        collateral: keyOf(c.symbol, m.chainId, c.asset),
        reserve: null,
        loan: keyOf(m.base.symbol, m.chainId, m.base.address),
        maxLtv: c.borrowCollateralFactor,
        liqLtv: c.liquidateCollateralFactor,
        eMode: null,
        borrowKey: `b:compound:${m.id}`,
        supplyKey: null,
        borrowApy: m.borrowApy,
        supplyApy: 0,
        availableUsd: Math.round(m.liquidityUsd),
        source: 'Compound v3 contract reads, on-chain',
        asOf: blockTime(m.blockTimestamp),
      });
  }
  // Curvance: an open market lends one token against the other; paused, matured and closed ones
  // are not offered, so the simulator never borrows from them.
  for (const r of curvance?.rows ?? []) {
    const t = r.token;
    if (r.state !== 'open' || r.small || !r.borrowable) continue;
    if (t.borrowApy === null || r.liquidityUsd === null || !(r.collateral.maxLtv > 0)) continue;
    const roomUsd = t.asset.priceUsd === null ? null : r.borrowRoom * t.asset.priceUsd;
    pairs.push({
      id: `curvance:${r.id}`,
      venue: 'Curvance',
      href: `/markets/curvance/${r.id}`,
      collateral: keyOf(r.collateral.asset.symbol, r.chainId, r.collateral.asset.address),
      reserve: null,
      loan: keyOf(t.asset.symbol, r.chainId, t.asset.address),
      maxLtv: r.collateral.maxLtv,
      liqLtv: r.collateral.liquidationLtv,
      eMode: null,
      borrowKey: `b:curvance:${r.id}`,
      supplyKey: null,
      borrowApy: t.borrowApy,
      supplyApy: 0,
      availableUsd: Math.round(
        roomUsd === null ? r.liquidityUsd : Math.min(r.liquidityUsd, roomUsd),
      ),
      source: 'Curvance market contracts, read on-chain',
      asOf: blockTime(curvance!.blockTimestamp),
    });
  }
  for (const l of eulerVaults) {
    if (l.borrowApy === null || l.cashUsd === null || !l.tvlUsd || !l.totalAssets) continue;
    const room =
      l.borrowCap === null
        ? Infinity
        : Math.max(0, l.borrowCap - (l.totalBorrowed ?? 0)) * (l.tvlUsd / l.totalAssets);
    const byAsset = new Map<string, (typeof l.collaterals)[number]>();
    for (const c of l.collaterals) {
      if (!(c.borrowLtv > 0) || c.ramping || !c.symbol) continue;
      const had = byAsset.get(lc(c.asset)!);
      if (!had || c.borrowLtv > had.borrowLtv) byAsset.set(lc(c.asset)!, c);
    }
    for (const [asset, c] of byAsset)
      pairs.push({
        id: `euler:${l.chainId}:${l.address.toLowerCase()}:${asset}`,
        venue: `Euler, ${l.name}`,
        href: `/vaults/${eulerVaultSlug(l.chainId, l.address)}`,
        collateral: keyOf(c.symbol!, l.chainId, asset),
        reserve: null,
        loan: keyOf(l.asset.symbol, l.chainId, l.asset.address),
        maxLtv: c.borrowLtv,
        liqLtv: c.liquidationLtv,
        eMode: null,
        borrowKey: `b:euler:${l.chainId}:${l.address.toLowerCase()}`,
        supplyKey: null,
        borrowApy: l.borrowApy,
        supplyApy: 0,
        availableUsd: Math.round(Math.min(l.cashUsd, room)),
        source: 'Euler vault contract, read on-chain',
        asOf: u.euler!.fetchedAt,
      });
  }

  // --- loops ----------------------------------------------------------------------------------
  const loopRoutes = new Map(routes.routes.filter((r) => r.kind === 'loop').map((r) => [r.id, r]));
  const loops = (lev?.rows ?? []).flatMap((l): Loop[] => {
    const r = loopRoutes.get(`loop:${l.id}`);
    const token = `${l.chainId}:${l.loan.symbol}`;
    if (!r || !tokens.has(token)) return [];
    const f = figures(l, LOOP_LEVERAGE, 'headline', 'worst');
    return [
      {
        id: r.id,
        token,
        name: r.name,
        detail: r.detail,
        href: r.href,
        logo: r.logo,
        venue: l.protocolLabel,
        earnKey: `v:${l.collateral.productSlug}`,
        borrowKey: l.borrowKey,
        collateralApy: f.collateralApyUsed,
        borrowApy: f.borrowUsed,
        maxLtv: l.maxLtv,
        liqLtv: l.liquidationLtv,
        availableUsd: Math.round(l.availableUsd),
        exit: r.exit,
        source: r.source,
        asOf: r.asOf,
      },
    ];
  });

  // Only tokens something uses: a start or a swap into any other would lead nowhere.
  const used = new Set([
    ...places.map((p) => p.token),
    ...pairs.flatMap((p) => [p.collateral, p.loan]),
    ...outPools.flatMap((p) => [...p.collateral.map((c) => c[0]), ...p.debt.map((d) => d[0])]),
    ...loops.map((l) => l.token),
  ]);
  for (const p of outPools) for (const c of p.collateral) if (!placeIds.has(c[2])) c[2] = '';
  return {
    tokens: [...tokens.values()].filter((t) => used.has(t.key)),
    places,
    pools: outPools,
    pairs: pairs.filter((p) => tokens.has(p.collateral) && tokens.has(p.loan)),
    loops,
    now: routes.now,
  };
}

export function getStrategyCatalog(): Promise<CatalogWire> {
  return memoized('strategy-catalog-2', load, 2 * 60_000, 30 * 60_000, { shared: true });
}
