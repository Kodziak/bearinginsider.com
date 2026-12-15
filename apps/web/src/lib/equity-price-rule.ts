import { signedPct } from './format';

/**
 * Premium or discount of a token's trading price to its reference price, and when we refuse to
 * compute one. Pure, shared by the list, the stock page and the token page.
 *
 * - Reference: the issuer's own price per token (Backed's indicative quote, Robinhood's bid/ask
 *   midpoint, Coinbase's NAV). It is not a trade.
 * - Trading price: our on-chain read of the deepest Uniswap v3 pool that passes the liquidity rule
 *   (DEX_RULE in @bearing/core), per token; a wrapped xStock is converted back to one xStock.
 * - Both are per token, so the multiplier is already in both (checked 2026-12-15: SNDKx quote 88.2
 *   per xStock at multiplier 8, Robinhood SNDK 698.3 per token at multiplier 8, i.e. 87.3 per share).
 * - A premium needs both prices within PREMIUM_MAX_GAP_MS of each other, read while the
 *   underlying's exchange was in its regular session (as Backed's asset list reported it, valid
 *   from when it was read until the next change it gave), and the token not halted.
 */

export const PREMIUM_MAX_GAP_MS = 30 * 60_000;

export interface RefPrice {
  value: number;
  /** When the price was stamped or fetched; null when unknown (no premium then). */
  at: string | null;
  /** Time to show next to the price when `at` is unknown (xStocks: end of the quote run). */
  shownAt?: string | null;
  /** "Backed's quote", "Robinhood bid/ask mid", "Coinbase NAV". */
  label: string;
}

export interface DexPrice {
  value: number;
  /** Block time of the read. */
  at: string;
  block: number;
  chainId: number;
  pool: string;
  fee: number;
  quoteSymbol: string;
  wrapped: boolean;
  /** Wrapped xStock: the wrapper the pool holds. */
  traded: string;
  /** Quote tokens in the pool, the depth the pool was picked by. */
  quoteBalance: number;
}

/** Session of the underlying's exchange, as Backed's asset list gave it. */
export interface Session {
  period: string;
  /** When it was read. */
  at: string;
  /** Next change Backed gave; null when none. */
  endsAt: string | null;
}

export type Premium =
  { value: number; at: string; reason?: never } | { value: null; at?: never; reason: string };

const PERIOD: Record<string, string> = {
  extended: 'in extended hours',
  overnight: 'in its overnight session',
  closed: 'closed',
};

export function premiumOf(
  ref: RefPrice | null,
  dex: DexPrice | null,
  session: Session | null,
  halted: boolean,
): Premium {
  if (!dex) return { value: null, reason: 'No pool passes the liquidity rule' };
  if (!ref) return { value: null, reason: 'The issuer gives no reference price' };
  if (halted) return { value: null, reason: 'The issuer flags trading as halted' };
  if (!ref.at) return { value: null, reason: 'The reference price has no time' };
  const r = Date.parse(ref.at);
  const d = Date.parse(dex.at);
  if (!Number.isFinite(r) || !Number.isFinite(d))
    return { value: null, reason: 'The reference price has no time' };
  if (Math.abs(r - d) > PREMIUM_MAX_GAP_MS)
    return { value: null, reason: 'The two prices are more than 30 minutes apart' };
  if (!session)
    return { value: null, reason: 'The session of the underlying at that time is not known' };
  const from = Date.parse(session.at);
  const to = session.endsAt ? Date.parse(session.endsAt) : NaN;
  const inside = (t: number) => t >= from && Number.isFinite(to) && t < to;
  if (!inside(r) || !inside(d))
    return { value: null, reason: 'The session of the underlying at that time is not known' };
  if (session.period !== 'market')
    return {
      value: null,
      reason: `The underlying's exchange was ${PERIOD[session.period] ?? `in its ${session.period} session`}`,
    };
  if (!(ref.value > 0)) return { value: null, reason: 'The issuer gives no reference price' };
  return { value: dex.value / ref.value - 1, at: new Date(Math.min(r, d)).toISOString() };
}

/** "+0.42%" / "−1.10%" (signedPct: zero at this precision carries no sign). */
export const premiumText = (v: number) => signedPct(v, 2);

/** Fee tier in words: 500 -> "0.05%". */
export const feeText = (fee: number) =>
  `${(fee / 10_000).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

/** A price per token: four decimals below $1, two above. */
export const priceText = (v: number | null | undefined) =>
  v === null || v === undefined
    ? '—'
    : `$${v.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2,
      })}`;
