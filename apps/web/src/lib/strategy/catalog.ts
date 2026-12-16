/** The places a strategy can use, looked up in the browser. Pure. */
import { byApy } from '../asset-routes';
import type { CatalogWire, Loop, Pair, Place, Pool, Token } from './model';

export interface Catalog {
  tokens: Map<string, Token>;
  places: Map<string, Place>;
  loops: Map<string, Loop>;
  pair(id: string): Pair | null;
  /** Places that take a token. */
  placesFor(token: string): Place[];
  loopsFor(token: string): Loop[];
  /** Ways to borrow against a token. */
  pairsFor(token: string): Pair[];
  /** Ways to borrow against a deposit: the reserve itself, or the product's shares. */
  pairsForPlace(place: Place): Pair[];
  now: number;
}

const group = <T>(list: T[], key: (t: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    const a = m.get(k);
    if (a) a.push(x);
    else m.set(k, [x]);
  }
  return m;
};

/**
 * One row per collateral and loan of a pool, at the highest LTV the pool allows for the two: its
 * own, or an e-mode category's (Aave Core lists some tokens in a dozen of them). Pairs never cross
 * pools. Isolated collateral backs only loans marked borrowable in isolation.
 */
export function poolPairs(p: Pool): Pair[] {
  const best = new Map<string, Pair>();
  const add = (c: number, d: number, ltv: number, liq: number, eMode: string | null) => {
    const col = p.collateral[c];
    const debt = p.debt[d];
    if (!col || !debt || col[1] === debt[1] || !(ltv >= 0.01)) return;
    if (col[7] && !debt[4]) return;
    const id = `pool:${p.key}:${col[1]}:${debt[1]}`;
    const had = best.get(id);
    if (had && had.maxLtv >= ltv) return;
    best.set(id, {
      id,
      venue: p.name,
      href: col[3],
      collateral: col[0],
      reserve: col[2],
      loan: debt[0],
      maxLtv: ltv,
      liqLtv: liq,
      eMode,
      borrowKey: `b:pool:${p.key}:${debt[1]}`,
      supplyKey: `s:pool:${p.key}:${col[1]}`,
      borrowApy: debt[2],
      supplyApy: col[6],
      availableUsd: debt[3],
      source: p.source,
      asOf: p.asOf,
    });
  };
  p.collateral.forEach((col, c) => p.debt.forEach((_, d) => add(c, d, col[4], col[5], null)));
  for (const [label, ltv, liq, cs, ds] of p.eModes)
    for (const c of cs) for (const d of ds) add(c, d, ltv, liq, label);
  return [...best.values()];
}

/** Biggest first: the order says how much is there, not which is better. */
const byRoom = (a: Pair, b: Pair) => b.availableUsd - a.availableUsd || a.id.localeCompare(b.id);

export function openCatalog(w: CatalogWire): Catalog {
  const tokens = new Map(w.tokens.map((t) => [t.key, t]));
  const places = new Map(w.places.map((p) => [p.id, p]));
  const pairs = [...w.pairs, ...w.pools.flatMap(poolPairs)].toSorted(byRoom);
  const pairById = new Map(pairs.map((p) => [p.id, p]));
  const byToken = group(w.places, (p) => p.token);
  const loopsBy = group(w.loops, (l) => l.token);
  const pairsBy = group(pairs, (p) => p.collateral);
  return {
    tokens,
    places,
    loops: new Map(w.loops.map((l) => [l.id, l])),
    pair: (id) => pairById.get(id) ?? null,
    placesFor: (t) => (byToken.get(t) ?? []).toSorted(byApy),
    loopsFor: (t) => loopsBy.get(t) ?? [],
    pairsFor: (t) => pairsBy.get(t) ?? [],
    pairsForPlace: (place) => pairs.filter((p) => backs(place, p, tokens)),
    now: w.now,
  };
}

/** Whether a deposit at `place` can serve as the collateral of `pair`. */
export function backs(place: Place, pair: Pair, tokens: Map<string, Token>): boolean {
  if (pair.reserve === place.id) return true;
  if (!place.slug) return false;
  const col = tokens.get(pair.collateral);
  return col?.product?.slug === place.slug && col.chain === tokens.get(place.token)?.chain;
}
