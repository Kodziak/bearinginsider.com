/**
 * The same plan at other rates: those of the last days we hold, and those of the day each step was
 * added. Pure. Only rates are swapped; the engine is the one that counts today's plan, so the
 * figures can be set side by side.
 *
 * Keys name a stored series: `v:<product>` a share price, `s:` and `b:` the supply and borrow rate
 * of a market (`reserve:<id>`, `pool:<pool>:<asset>`, `morpho:<id>`, `compound:<id>`, `curvance:<id>`,
 * `euler:<chain>:<vault>`). past.server.ts reads them.
 */
import type { Catalog } from './catalog';
import { run, type BoxState, type Result } from './engine';
import type { Box, Place, Strategy, Token } from './model';

export const PAST_DAYS = [7, 30, 90, 365] as const;
export type PastDays = (typeof PAST_DAYS)[number];
export const MAX_PAST_KEYS = 60;

/** Yearly rate over a window that ended now, with the dates of the reads behind it. */
export interface PastRate {
  rate: number;
  from: number;
  to: number;
}
export interface PastSeries {
  source: string;
  /** Set when only the last days are ever kept, so a longer window never fills. */
  keptDays?: number;
  /** The first read we hold; null when we hold none. */
  since: number | null;
  windows: Partial<Record<PastDays, PastRate>>;
}
/** Null: looked up, and we hold nothing. A key left out was not looked up. */
export type Past = Record<string, PastSeries | null>;

const KEY =
  /^(v:[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}|[sb]:(reserve|morpho|compound|curvance|pool|euler):[a-zA-Z0-9._:-]{1,160})$/;
export const isPastKey = (k: string) => KEY.test(k);

export const placeKey = (p: Place) => (p.slug ? `v:${p.slug}` : `s:${p.id}`);
const tokenKey = (t: Token | null) => (t?.product ? `v:${t.product.slug}` : null);

/** Series behind one counted box, with the name to show when one is missing. */
function keysOf(st: BoxState): string[] {
  const { box } = st;
  if (!st.counted) return [];
  if (box.kind === 'deposit') return st.place ? [placeKey(st.place)] : [];
  if (box.kind === 'loop')
    return st.loop ? [st.loop.earnKey, ...(st.leverage > 1 ? [st.loop.borrowKey] : [])] : [];
  const own = tokenKey(st.token);
  const keys = own ? [own] : [];
  if (box.kind === 'borrow' && st.pair) {
    if (st.debtUnits > 0) keys.push(st.pair.borrowKey);
    if (st.pair.supplyKey && st.pair.supplyApy > 0) keys.push(st.pair.supplyKey);
  }
  return keys;
}

/** Every series a plan needs, each once, in a stable order. */
export const pastKeys = (r: Result): string[] =>
  [...new Set(r.order.flatMap((id) => keysOf(r.boxes.get(id)!)).filter(isPastKey))]
    .toSorted()
    .slice(0, MAX_PAST_KEYS);

/** The catalog with other rates; what `rate` answers undefined for keeps today's. */
function withRates(cat: Catalog, rate: (key: string) => number | undefined): Catalog {
  const tokens = new Map(
    [...cat.tokens].map(([k, t]) => {
      const v = t.product ? rate(`v:${t.product.slug}`) : undefined;
      return [k, v === undefined ? t : { ...t, product: { ...t.product!, apy: v } }];
    }),
  );
  const places = new Map(
    [...cat.places].map(([k, p]) => {
      const v = rate(placeKey(p));
      return [k, v === undefined ? p : { ...p, apy: v }];
    }),
  );
  const loops = new Map(
    [...cat.loops].map(([k, l]) => [
      k,
      {
        ...l,
        collateralApy: rate(l.earnKey) ?? l.collateralApy,
        borrowApy: rate(l.borrowKey) ?? l.borrowApy,
      },
    ]),
  );
  return {
    ...cat,
    tokens,
    places,
    loops,
    pair: (id) => {
      const p = cat.pair(id);
      return (
        p && {
          ...p,
          borrowApy: rate(p.borrowKey) ?? p.borrowApy,
          supplyApy: (p.supplyKey ? rate(p.supplyKey) : undefined) ?? p.supplyApy,
        }
      );
    },
  };
}

export interface Missing {
  id: string;
  since: number | null;
  keptDays: number | null;
}

export type PastResult =
  /** Boxes whose stored rates do not reach back this far, and when they start. */
  | { days: PastDays; ok: false; missing: Missing[] }
  | { days: PastDays; ok: true; earned: number; net: number | null; interest: number };

/**
 * What the plan would have earned over each window that ended now: the amounts of today's plan at
 * the rates of that time. Rates typed by the reader are a "what if" for the future and are left out.
 */
export function pastResults(s: Strategy, cat: Catalog, r: Result, past: Past): PastResult[] {
  const plain: Strategy = {
    ...s,
    boxes: s.boxes.map((b): Box =>
      b.kind === 'deposit'
        ? { ...b, apy: null }
        : b.kind === 'borrow'
          ? { ...b, borrowApy: null }
          : b.kind === 'loop'
            ? { ...b, apy: null, borrowApy: null }
            : b,
    ),
  };
  return PAST_DAYS.map((days) => {
    const rate = (k: string) => past[k]?.windows[days]?.rate;
    const missing = r.order.flatMap((id): Missing[] => {
      const short = keysOf(r.boxes.get(id)!).filter((k) => rate(k) === undefined);
      if (!short.length) return [];
      const starts = short.map((k) => past[k]?.since ?? null);
      const kept = short.flatMap((k) => past[k]?.keptDays ?? []);
      return [
        {
          id,
          since: starts.includes(null) ? null : Math.max(...(starts as number[])),
          keptDays: kept.length ? Math.min(...kept) : null,
        },
      ];
    });
    if (missing.length) return { days, ok: false, missing };
    const x = run(plain, withRates(cat, rate));
    const v0 = x.valueAt(0);
    const earned = x.valueAt(days) - v0;
    return {
      days,
      ok: true,
      earned,
      net: v0 > 0 ? (1 + earned / v0) ** (365 / days) - 1 : null,
      interest: x.borrowCostAt(days),
    };
  });
}

export interface Since {
  /** Days the steps were added, the first and the last. */
  from: number;
  to: number;
  before: Result;
  /** Boxes counted with the reader's own rate on both sides. */
  typed: number;
  /** Boxes whose place is no longer in the catalog. */
  gone: number;
}

const typedRate = (b: Box) =>
  ('apy' in b && b.apy !== null) || ('borrowApy' in b && b.borrowApy !== null);

/**
 * The plan at the rates each step had on the day it was added; null while every step is from today.
 * Amounts and prices are today's on both sides, so the difference is the rates alone.
 */
export function sinceAdded(s: Strategy, cat: Catalog, now: number): Since | null {
  const days = s.boxes.flatMap((b) => ('seen' in b && b.seen ? [b.seen.at] : []));
  if (!days.length) return null;
  const from = Math.min(...days);
  const day = (t: number) => Math.floor(t / 86_400_000);
  if (day(from) >= day(now)) return null;
  const boxes = s.boxes.map((b): Box => {
    if (b.kind === 'deposit') return { ...b, apy: b.apy ?? b.seen?.apy ?? null };
    if (b.kind === 'borrow') return { ...b, borrowApy: b.borrowApy ?? b.seen?.borrowApy ?? null };
    if (b.kind === 'loop')
      return {
        ...b,
        apy: b.apy ?? b.seen?.apy ?? null,
        borrowApy: b.borrowApy ?? b.seen?.borrowApy ?? null,
      };
    return b;
  });
  const before = run({ ...s, boxes }, cat);
  return {
    from,
    to: Math.max(...days),
    before,
    typed: s.boxes.filter(typedRate).length,
    gone: [...before.boxes.values()].filter((b) => b.issues.some((i) => i.kind === 'gone')).length,
  };
}
